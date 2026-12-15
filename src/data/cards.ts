// Credit cards (T12, ADR-008, ADR-022). A card is an account with closing and due days; its
// transactions carry the statement they belong to (invoice_month, the due month).
//
//   purchase            N card expenses (installment i/N, one per statement), same purchase_group
//   pre-loaded statement one card transaction for a statement known only by its total, at most one
//                       per card and statement ("Parcelas anteriores": what the bank already had
//                       on it before the app); purchases logged in the app add to it
//   "Informar fatura real" a card adjustment for the difference ("não identificado no cartão", ADR-009)
//   "Pagar fatura"      transfer checking −X → card +X, the card leg tagged with the statement;
//                       never an expense, so category totals do not count it twice
//
// Signs follow the card's point of view: what is owed is negative.

import { defaultAccountColor, type AccountColor } from '../domain/accountColor.ts'
import { pendingStatements, type PendingStatement } from '../domain/cardUse.ts'
import { purchaseInstallments, statementAdjustment, statementDates, statementSummary } from '../domain/installments.ts'
import { monthLabel, monthOf, type Month } from '../domain/month.ts'
import { ACCOUNT_COLUMNS, toAccount, type Account } from './accounts.ts'
import { getClient } from './client.ts'
import { assertMonth } from './recurring.ts'
import {
  assertDate,
  assertPositiveCents,
  insertRows,
  listTransactions,
  localDate,
  TRANSACTION_COLUMNS,
  toTransaction,
  type NewRow,
  type Transaction,
} from './transactions.ts'
import type { AccountRow, TransactionRow } from './types.ts'

export type Card = Account & { type: 'card'; closingDay: number; dueDay: number }

export function isCard(account: Account): account is Card {
  return account.type === 'card' && account.closingDay !== null && account.dueDay !== null
}

/** color is chosen in "Editar"; a new card takes the next default (ADR-041). */
export type NewCard = { name: string; bank?: string | null; closingDay: number; dueDay: number; color?: AccountColor; inUse?: boolean }

function assertDay(day: number, label: string): void {
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error(`Invalid ${label} day: ${day}`)
}

/** Active cards of the household (RLS), oldest first. */
export async function listCards(): Promise<Card[]> {
  const { data, error } = await getClient()
    .from('accounts')
    .select(ACCOUNT_COLUMNS)
    .eq('type', 'card')
    .eq('archived', false)
    .order('created_at')
  if (error) throw new Error(`Failed to load cards: ${error.message}`)
  return ((data ?? []) as AccountRow[]).map(toAccount).filter(isCard)
}

export async function getCard(id: string): Promise<Card> {
  const { data, error } = await getClient().from('accounts').select(ACCOUNT_COLUMNS).eq('id', id).single<AccountRow>()
  if (error) throw new Error(`Failed to load card: ${error.message}`)
  const account = toAccount(data)
  if (!isCard(account)) throw new Error('Account is not a card')
  return account
}

export async function createCard(householdId: string, input: NewCard): Promise<Card> {
  const name = input.name.trim()
  if (!name) throw new Error('Name is required')
  assertDay(input.closingDay, 'closing')
  assertDay(input.dueDay, 'due')
  const color = defaultAccountColor('card', (await listCards()).length)
  const { data, error } = await getClient()
    .from('accounts')
    .insert({
      household_id: householdId,
      type: 'card',
      name,
      bank: input.bank?.trim() || null,
      opening_balance_cents: 0,
      closing_day: input.closingDay,
      due_day: input.dueDay,
      color,
    })
    .select(ACCOUNT_COLUMNS)
    .single<AccountRow>()
  if (error) throw new Error(`Failed to create card: ${error.message}`)
  const card = toAccount(data)
  if (!isCard(card)) throw new Error('Failed to create card: not a card')
  return card
}

/** Thrown when a card with something left to pay is turned off (ADR-061). Nothing is saved. */
export class CardStillOwedError extends Error {
  readonly pending: PendingStatement[]

  constructor(pending: PendingStatement[]) {
    super('The card still has statements to pay')
    this.name = 'CardStillOwedError'
    this.pending = pending
  }
}

/**
 * Edits name, bank, closing and due days and whether the card is in use. Purchases already logged
 * keep their statements. Turning off is refused while a statement has something left to pay.
 */
export async function updateCard(card: Card, input: NewCard): Promise<Card> {
  const name = input.name.trim()
  if (!name) throw new Error('Name is required')
  assertDay(input.closingDay, 'closing')
  assertDay(input.dueDay, 'due')
  if (input.inUse === false && card.inUse !== false) {
    const pending = pendingStatements(await listTransactions({ accountId: card.id }))
    if (pending.length > 0) throw new CardStillOwedError(pending)
  }
  const { data, error } = await getClient()
    .from('accounts')
    .update({
      name,
      bank: input.bank?.trim() || null,
      closing_day: input.closingDay,
      due_day: input.dueDay,
      ...(input.color && { color: input.color }),
      ...(input.inUse !== undefined && { in_use: input.inUse }),
    })
    .eq('id', card.id)
    .select(ACCOUNT_COLUMNS)
    .single<AccountRow>()
  if (error) throw new Error(`Failed to update card: ${error.message}`)
  const updated = toAccount(data)
  if (!isCard(updated)) throw new Error('Failed to update card: not a card')
  return updated
}

/**
 * "Excluir" a card: a card with nothing on it is deleted; one with any transaction (purchases,
 * pre-loaded statements, adjustments, payments) is archived instead, so its history stays and
 * it leaves Contas and "+ Gasto".
 */
export async function removeCard(card: Card): Promise<'deleted' | 'archived'> {
  const client = getClient()
  const { data, error } = await client.from('transactions').select('id').eq('account_id', card.id).limit(1)
  if (error) throw new Error(`Failed to check card: ${error.message}`)
  if ((data ?? []).length > 0) {
    const { error: archiveError } = await client.from('accounts').update({ archived: true }).eq('id', card.id)
    if (archiveError) throw new Error(`Failed to archive card: ${archiveError.message}`)
    return 'archived'
  }
  const { error: deleteError } = await client.from('accounts').delete().eq('id', card.id)
  if (deleteError) throw new Error(`Failed to delete card: ${deleteError.message}`)
  return 'deleted'
}

/** Every transaction of the statements due in that month, across cards (RLS). Newest first. */
export async function listStatementTransactions(invoiceMonth: Month): Promise<Transaction[]> {
  assertMonth(invoiceMonth)
  const { data, error } = await getClient()
    .from('transactions')
    .select(TRANSACTION_COLUMNS)
    .eq('invoice_month', invoiceMonth)
    .order('date', { ascending: false })
    .order('created_at', { ascending: false })
  if (error) throw new Error(`Failed to load statements: ${error.message}`)
  return ((data ?? []) as TransactionRow[]).map(toTransaction)
}

async function listCardStatement(card: Card, invoiceMonth: Month): Promise<Transaction[]> {
  return (await listStatementTransactions(invoiceMonth)).filter((transaction) => transaction.accountId === card.id)
}

// ---------------------------------------------------------------------------
// Purchases

export type CardPurchaseInput = {
  /** Positive cents: the whole purchase, split across the installments. */
  amountCents: number
  /** 1 = one-time. */
  installments: number
  categoryId: string
  description: string
  /** 'YYYY-MM-DD'; defaults to today. Decides the first statement. */
  date?: string
}

/** A purchase as the user entered it, rebuilt from its installments. */
export type CardPurchase = {
  purchaseGroup: string
  accountId: string
  date: string
  /** Positive cents. */
  totalCents: number
  installments: number
  categoryId: string | null
  description: string | null
  /** Installments, first to last. */
  transactions: Transaction[]
}

function purchaseRows(card: Card, group: string, input: CardPurchaseInput): NewRow[] {
  const { amountCents, installments, categoryId, description, date = localDate() } = input
  assertPositiveCents(amountCents)
  if (!categoryId) throw new Error('A card purchase needs a category')
  assertDate(date)
  return purchaseInstallments(date, amountCents, installments, card).map((installment) => ({
    household_id: card.householdId,
    account_id: card.id,
    date,
    competence_month: monthOf(date),
    amount_cents: -installment.amountCents,
    type: 'expense' as const,
    category_id: categoryId,
    description: description.trim() || null,
    invoice_month: installment.invoiceMonth,
    installment_number: installment.number,
    installment_count: installment.count,
    purchase_group: group,
  }))
}

/** A one-time or N-installment card purchase: one expense per statement, saved in one request. */
export async function createCardPurchase(card: Card, input: CardPurchaseInput): Promise<Transaction[]> {
  return insertRows(purchaseRows(card, crypto.randomUUID(), input))
}

function toPurchase(group: string, transactions: Transaction[]): CardPurchase {
  const sorted = [...transactions].sort((a, b) => (a.installmentNumber ?? 0) - (b.installmentNumber ?? 0))
  const first = sorted[0]
  if (!first) throw new Error('Purchase not found')
  return {
    purchaseGroup: group,
    accountId: first.accountId,
    date: first.date,
    totalCents: -sorted.reduce((total, transaction) => total + transaction.amountCents, 0),
    installments: first.installmentCount ?? sorted.length,
    categoryId: first.categoryId,
    description: first.description,
    transactions: sorted,
  }
}

export async function getCardPurchase(purchaseGroup: string): Promise<CardPurchase> {
  const { data, error } = await getClient().from('transactions').select(TRANSACTION_COLUMNS).eq('purchase_group', purchaseGroup)
  if (error) throw new Error(`Failed to load purchase: ${error.message}`)
  return toPurchase(purchaseGroup, ((data ?? []) as TransactionRow[]).map(toTransaction))
}

async function deleteByIds(ids: string[]): Promise<void> {
  const { error } = await getClient().from('transactions').delete().in('id', ids)
  if (error) throw new Error(`Failed to delete purchase: ${error.message}`)
}

/**
 * Edits a whole purchase (amount, installments, category, description, date). With the same number
 * of installments the rows are rewritten in place, in one request, so they keep their author
 * (ADR-057). Otherwise the new installments are saved first, then the old ones deleted; if that fails the new ones are removed again, so the
 * purchase is never lost nor doubled (same compensation as ADR-017).
 */
export async function updateCardPurchase(card: Card, purchaseGroup: string, input: CardPurchaseInput): Promise<CardPurchase> {
  const current = await getCardPurchase(purchaseGroup)
  if (current.accountId !== card.id) throw new Error('Purchase belongs to another card')
  const rows = purchaseRows(card, purchaseGroup, input)
  if (rows.length === current.transactions.length) {
    const { data, error } = await getClient()
      .from('transactions')
      .upsert(
        rows.map((row, index) => ({ ...row, id: current.transactions[index]!.id })),
        { onConflict: 'id' },
      )
      .select(TRANSACTION_COLUMNS)
    if (error) throw new Error(`Failed to update purchase: ${error.message}`)
    return toPurchase(purchaseGroup, ((data ?? []) as TransactionRow[]).map(toTransaction))
  }
  const created = await insertRows(rows)
  try {
    await deleteByIds(current.transactions.map((transaction) => transaction.id))
  } catch (failure) {
    await deleteByIds(created.map((transaction) => transaction.id)).catch(() => undefined)
    throw failure
  }
  return toPurchase(purchaseGroup, created)
}

/** Deletes every installment of the purchase. */
export async function deleteCardPurchase(purchaseGroup: string): Promise<void> {
  const { error } = await getClient().from('transactions').delete().eq('purchase_group', purchaseGroup)
  if (error) throw new Error(`Failed to delete purchase: ${error.message}`)
}

// ---------------------------------------------------------------------------
// Statements

/**
 * "Informar fatura real" (ADR-009): records the difference between the real statement and what
 * the app has on it as a card adjustment ("não identificado no cartão"). Null when they match.
 */
export async function reconcileStatement(
  card: Card,
  invoiceMonth: Month,
  realTotalCents: number,
  date = localDate(),
): Promise<Transaction | null> {
  assertMonth(invoiceMonth)
  if (!Number.isSafeInteger(realTotalCents) || realTotalCents < 0) throw new Error(`Invalid statement: ${realTotalCents}`)
  assertDate(date)
  const recorded = statementSummary(await listCardStatement(card, invoiceMonth), invoiceMonth).totalCents
  const difference = statementAdjustment(recorded, realTotalCents)
  if (difference === 0) return null
  const [adjustment] = await insertRows([
    {
      household_id: card.householdId,
      account_id: card.id,
      date,
      competence_month: monthOf(date),
      amount_cents: difference,
      type: 'adjustment',
      invoice_month: invoiceMonth,
    },
  ])
  if (!adjustment) throw new Error('Failed to save transaction: nothing returned')
  return adjustment
}

/** Thrown when the card already has a pre-loaded amount for that statement. */
export class PreloadedStatementExistsError extends Error {
  constructor() {
    super('The card already has a pre-loaded statement for that month')
    this.name = 'PreloadedStatementExistsError'
  }
}

async function assertNoOtherPreloaded(card: Card, invoiceMonth: Month, exceptId?: string): Promise<void> {
  const { data, error } = await getClient()
    .from('transactions')
    .select('id')
    .eq('account_id', card.id)
    .eq('type', 'preloaded_statement')
    .eq('invoice_month', invoiceMonth)
  if (error) throw new Error(`Failed to check statements: ${error.message}`)
  if (((data ?? []) as { id: string }[]).some((row) => row.id !== exceptId)) throw new PreloadedStatementExistsError()
}

function preloadedFields(card: Card, invoiceMonth: Month, amountCents: number) {
  assertMonth(invoiceMonth)
  assertPositiveCents(amountCents)
  const date = statementDates(invoiceMonth, card).closingDate
  return { date, competence_month: monthOf(date), amount_cents: -amountCents, invoice_month: invoiceMonth }
}

/**
 * A statement known only by its total (ADR-008): what the bank already has on it (installments
 * from before the app). Dated on its closing day; one per card and statement.
 */
export async function createPreloadedStatement(card: Card, invoiceMonth: Month, amountCents: number): Promise<Transaction> {
  const fields = preloadedFields(card, invoiceMonth, amountCents)
  await assertNoOtherPreloaded(card, invoiceMonth)
  const [statement] = await insertRows([
    { household_id: card.householdId, account_id: card.id, type: 'preloaded_statement', ...fields },
  ])
  if (!statement) throw new Error('Failed to save transaction: nothing returned')
  return statement
}

/** Changes the month or the amount of a pre-loaded statement. */
export async function updatePreloadedStatement(
  card: Card,
  id: string,
  { invoiceMonth, amountCents }: { invoiceMonth: Month; amountCents: number },
): Promise<Transaction> {
  const fields = preloadedFields(card, invoiceMonth, amountCents)
  await assertNoOtherPreloaded(card, invoiceMonth, id)
  const { data, error } = await getClient()
    .from('transactions')
    .update(fields)
    .eq('id', id)
    .eq('account_id', card.id)
    .eq('type', 'preloaded_statement')
    .select(TRANSACTION_COLUMNS)
    .single<TransactionRow>()
  if (error) throw new Error(`Failed to update statement: ${error.message}`)
  return toTransaction(data)
}

/** Deletes a pre-loaded statement of the card. */
export async function deletePreloadedStatement(card: Card, id: string): Promise<void> {
  const { error } = await getClient()
    .from('transactions')
    .delete()
    .eq('id', id)
    .eq('account_id', card.id)
    .eq('type', 'preloaded_statement')
  if (error) throw new Error(`Failed to delete statement: ${error.message}`)
}

export type StatementPayment = {
  /** Positive cents; may be less than the statement (partial payment). */
  amountCents: number
  /** 'YYYY-MM-DD'; defaults to today. */
  date?: string
}

/** "Pagar fatura": a transfer checking → card, in one request. Lowers checking; not an expense. */
export async function payStatement(
  checking: Account,
  card: Card,
  invoiceMonth: Month,
  { amountCents, date = localDate() }: StatementPayment,
): Promise<Transaction[]> {
  if (checking.type !== 'checking') throw new Error('Source must be a checking account')
  assertMonth(invoiceMonth)
  assertPositiveCents(amountCents)
  assertDate(date)
  const common = {
    household_id: card.householdId,
    date,
    competence_month: monthOf(date),
    type: 'transfer' as const,
    transfer_group: crypto.randomUUID(),
    description: `Fatura ${card.name} ${monthLabel(invoiceMonth)}`,
  }
  return insertRows([
    { ...common, account_id: checking.id, amount_cents: -amountCents },
    { ...common, account_id: card.id, amount_cents: amountCents, invoice_month: invoiceMonth },
  ])
}

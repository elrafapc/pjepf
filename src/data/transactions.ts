// Transactions: the actuals behind every balance (ADR-007). Amounts are signed from the
// account's point of view (+ in, − out). Moves between accounts are two legs sharing a
// transfer_group, inserted in one request so they are saved together.
//
// Savings-box movements (SCREENS.md §4):
//   deposit     checking −X (transfer) → savings +X (transfer)
//   yield       savings +X (yield)
//   withdrawal  savings −X (withdrawal, reason required) → checking +X (transfer, same reason)
// Reconciliation (ADR-009): an adjustment for the difference, shown as "não identificado".

import { balance, reconciliationAdjustment, transactionOrigin } from '../domain/balances.ts'
import { monthOf, type Month } from '../domain/month.ts'
import { getAccount, type Account } from './accounts.ts'
import { getClient } from './client.ts'
import { assertMonth } from './recurring.ts'
import type { TransactionRow, TransactionType } from './types.ts'

export type Transaction = {
  id: string
  householdId: string
  accountId: string
  date: string
  competenceMonth: Month
  /** Signed cents. */
  amountCents: number
  type: TransactionType
  categoryId: string | null
  description: string | null
  transferGroup: string | null
  monthEntryId: string | null
  /** Card only: the statement (by due month) it belongs to. */
  invoiceMonth: Month | null
  installmentNumber: number | null
  installmentCount: number | null
  /** Card only: shared by the installments of one purchase. */
  purchaseGroup: string | null
  createdAt: string
}

export type TransactionFilter = {
  accountId?: string
  /** Inclusive 'YYYY-MM-DD'. */
  from?: string
  /** Exclusive 'YYYY-MM-DD' (e.g. the next month's first day). */
  before?: string
}

export type Movement = {
  /** Positive cents; the sign comes from the movement. */
  amountCents: number
  /** 'YYYY-MM-DD'; defaults to today. */
  date?: string
}

export const TRANSACTION_COLUMNS =
  'id, household_id, account_id, date, competence_month, amount_cents, type, category_id, description, transfer_group, invoice_month, installment_number, installment_count, purchase_group, month_entry_id, created_at'

export function toTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    householdId: row.household_id,
    accountId: row.account_id,
    date: row.date,
    competenceMonth: row.competence_month,
    amountCents: Number(row.amount_cents),
    type: row.type,
    categoryId: row.category_id,
    description: row.description,
    transferGroup: row.transfer_group,
    monthEntryId: row.month_entry_id,
    invoiceMonth: row.invoice_month ?? null,
    installmentNumber: row.installment_number ?? null,
    installmentCount: row.installment_count ?? null,
    purchaseGroup: row.purchase_group ?? null,
    createdAt: row.created_at,
  }
}

/** Today in local time, 'YYYY-MM-DD'. */
export function localDate(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function assertPositiveCents(value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`Invalid amount: ${value} (expected positive integer cents)`)
  }
}

export function assertDate(value: string): void {
  monthOf(value)
}

export type NewRow = Omit<Partial<TransactionRow>, 'id' | 'created_at'> & {
  household_id: string
  account_id: string
  date: string
  competence_month: Month
  amount_cents: number
  type: TransactionType
}

export async function insertRows(rows: NewRow[]): Promise<Transaction[]> {
  const { data, error } = await getClient().from('transactions').insert(rows).select(TRANSACTION_COLUMNS)
  if (error) throw new Error(`Failed to save transaction: ${error.message}`)
  return ((data ?? []) as TransactionRow[]).map(toTransaction)
}

async function insertOne(row: NewRow): Promise<Transaction> {
  const [transaction] = await insertRows([row])
  if (!transaction) throw new Error('Failed to save transaction: nothing returned')
  return transaction
}

/** Newest first. Without a filter: every transaction of the household (RLS). */
export async function listTransactions(filter: TransactionFilter = {}): Promise<Transaction[]> {
  let query = getClient().from('transactions').select(TRANSACTION_COLUMNS)
  if (filter.accountId) query = query.eq('account_id', filter.accountId)
  if (filter.from) query = query.gte('date', filter.from)
  if (filter.before) query = query.lt('date', filter.before)
  const { data, error } = await query.order('date', { ascending: false }).order('created_at', { ascending: false })
  if (error) throw new Error(`Failed to load transactions: ${error.message}`)
  return ((data ?? []) as TransactionRow[]).map(toTransaction)
}

/** Signed amounts of every transaction of the household, for balancesByAccount. */
export async function listMovements(): Promise<{ accountId: string; amountCents: number }[]> {
  const { data, error } = await getClient().from('transactions').select('account_id, amount_cents')
  if (error) throw new Error(`Failed to load balances: ${error.message}`)
  return ((data ?? []) as Pick<TransactionRow, 'account_id' | 'amount_cents'>[]).map((row) => ({
    accountId: row.account_id,
    amountCents: Number(row.amount_cents),
  }))
}

/** Current balance of one account, read fresh from the database. */
export async function getBalance(account: Pick<Account, 'id' | 'openingBalanceCents'>): Promise<number> {
  const { data, error } = await getClient().from('transactions').select('amount_cents').eq('account_id', account.id)
  if (error) throw new Error(`Failed to load balance: ${error.message}`)
  const rows = (data ?? []) as Pick<TransactionRow, 'amount_cents'>[]
  return balance(
    account.openingBalanceCents,
    rows.map((row) => ({ amountCents: Number(row.amount_cents) })),
  )
}

export async function deleteTransaction(id: string): Promise<void> {
  const { error } = await getClient().from('transactions').delete().eq('id', id)
  if (error) throw new Error(`Failed to delete transaction: ${error.message}`)
}

export async function getTransaction(id: string): Promise<Transaction> {
  const { data, error } = await getClient()
    .from('transactions')
    .select(TRANSACTION_COLUMNS)
    .eq('id', id)
    .single<TransactionRow>()
  if (error) throw new Error(`Failed to load transaction: ${error.message}`)
  return toTransaction(data)
}

/**
 * Loads the transaction and throws unless the statement may change it (transactionOrigin): card
 * installments change as a whole purchase (src/data/cards.ts), plan transactions from the month.
 */
async function getManualTransaction(id: string): Promise<Transaction> {
  const transaction = await getTransaction(id)
  if (transactionOrigin(transaction) !== 'manual') {
    throw new Error('Only daily expenses, adjustments and pre-loaded statements can be edited here; plan items change from the month, card purchases as a whole')
  }
  return transaction
}

export type TransactionEdit = {
  /** Positive cents; the transaction keeps its sign. */
  amountCents?: number
  /** Expenses only; a daily expense always keeps a category (ADR-020). */
  categoryId?: string
  /** Empty = none. */
  description?: string
  /** 'YYYY-MM-DD'; the competence month follows the date. */
  date?: string
}

/**
 * Edits a daily expense or an adjustment from the statement (T11a). Plan transactions are
 * refused: they follow their month item (ADR-017, ADR-018).
 */
export async function updateManualTransaction(id: string, edit: TransactionEdit): Promise<Transaction> {
  const current = await getManualTransaction(id)
  const patch: Partial<TransactionRow> = {}
  if (edit.amountCents !== undefined) {
    assertPositiveCents(edit.amountCents)
    patch.amount_cents = current.amountCents < 0 ? -edit.amountCents : edit.amountCents
  }
  if (edit.categoryId !== undefined) {
    if (current.type !== 'expense') throw new Error('Only an expense has a category')
    if (!edit.categoryId) throw new Error('A daily expense needs a category')
    patch.category_id = edit.categoryId
  }
  if (edit.description !== undefined) patch.description = edit.description.trim() || null
  if (edit.date !== undefined) {
    assertDate(edit.date)
    patch.date = edit.date
    patch.competence_month = monthOf(edit.date)
  }
  if (Object.keys(patch).length === 0) return current
  const { data, error } = await getClient()
    .from('transactions')
    .update(patch)
    .eq('id', id)
    .select(TRANSACTION_COLUMNS)
    .single<TransactionRow>()
  if (error) throw new Error(`Failed to update transaction: ${error.message}`)
  return toTransaction(data)
}

/** Deletes a daily expense, an adjustment or a pre-loaded statement; plan transactions are undone from the month. */
export async function deleteManualTransaction(id: string): Promise<void> {
  await getManualTransaction(id)
  await deleteTransaction(id)
}

function requireType(account: Account, type: Account['type'], role: string): void {
  if (account.type !== type) throw new Error(`${role} must be a ${type} account`)
}

/** Deposit into a savings box: a transfer out of checking into the box. */
export async function deposit(
  checking: Account,
  savings: Account,
  { amountCents, date = localDate() }: Movement,
): Promise<Transaction[]> {
  requireType(checking, 'checking', 'Source')
  requireType(savings, 'savings', 'Destination')
  assertPositiveCents(amountCents)
  assertDate(date)
  const common = { household_id: savings.householdId, date, competence_month: monthOf(date), type: 'transfer' as const }
  const group = crypto.randomUUID()
  return insertRows([
    { ...common, account_id: checking.id, amount_cents: -amountCents, transfer_group: group },
    { ...common, account_id: savings.id, amount_cents: amountCents, transfer_group: group },
  ])
}

/** Savings-box yield. */
export async function recordYield(savings: Account, { amountCents, date = localDate() }: Movement): Promise<Transaction> {
  requireType(savings, 'savings', 'Account')
  assertPositiveCents(amountCents)
  assertDate(date)
  return insertOne({
    household_id: savings.householdId,
    account_id: savings.id,
    date,
    competence_month: monthOf(date),
    amount_cents: amountCents,
    type: 'yield',
  })
}

/**
 * Withdrawal from a savings box into checking. The reason is mandatory (it is what the screen
 * highlights), and the box cannot go below zero.
 */
export async function withdraw(
  savings: Account,
  checking: Account,
  { amountCents, date = localDate(), reason }: Movement & { reason: string },
): Promise<Transaction[]> {
  requireType(savings, 'savings', 'Source')
  requireType(checking, 'checking', 'Destination')
  assertPositiveCents(amountCents)
  assertDate(date)
  const description = reason.trim()
  if (!description) throw new Error('A withdrawal needs a reason')
  if (amountCents > (await getBalance(savings))) throw new Error('Withdrawal is larger than the balance')
  const common = { household_id: savings.householdId, date, competence_month: monthOf(date), description }
  const group = crypto.randomUUID()
  return insertRows([
    { ...common, account_id: savings.id, amount_cents: -amountCents, type: 'withdrawal', transfer_group: group },
    { ...common, account_id: checking.id, amount_cents: amountCents, type: 'transfer', transfer_group: group },
  ])
}

/**
 * Reconciliation (ADR-009): records the difference between the real balance and the computed
 * one as an adjustment ("não identificado"). Returns null when they already match.
 */
export async function reconcile(accountId: string, realBalanceCents: number, date = localDate()): Promise<Transaction | null> {
  if (!Number.isSafeInteger(realBalanceCents)) throw new Error(`Invalid balance: ${realBalanceCents}`)
  assertDate(date)
  const account = await getAccount(accountId)
  const difference = reconciliationAdjustment(await getBalance(account), realBalanceCents)
  if (difference === 0) return null
  return insertOne({
    household_id: account.householdId,
    account_id: account.id,
    date,
    competence_month: monthOf(date),
    amount_cents: difference,
    type: 'adjustment',
  })
}

export type PlanIncome = {
  account: Account
  amountCents: number
  /** Month the income belongs to (competence), not necessarily the month it arrived. */
  month: Month
  description: string
  monthEntryId?: string | null
  date?: string
}

/** Income into checking from the month plan (ADR-017): a received item or the profit distribution. */
export async function createPlanIncome({
  account,
  amountCents,
  month,
  description,
  monthEntryId = null,
  date = localDate(),
}: PlanIncome): Promise<Transaction> {
  requireType(account, 'checking', 'Account')
  assertPositiveCents(amountCents)
  assertMonth(month)
  assertDate(date)
  return insertOne({
    household_id: account.householdId,
    account_id: account.id,
    date,
    competence_month: month,
    amount_cents: amountCents,
    type: 'income',
    description,
    month_entry_id: monthEntryId,
  })
}

export type PlanExpense = PlanIncome

/**
 * Expense out of checking from the month plan (ADR-018): a fixed expense or other outflow
 * marked paid. amountCents is positive; the transaction is stored negative.
 */
export async function createPlanExpense({
  account,
  amountCents,
  month,
  description,
  monthEntryId = null,
  date = localDate(),
}: PlanExpense): Promise<Transaction> {
  requireType(account, 'checking', 'Account')
  assertPositiveCents(amountCents)
  assertMonth(month)
  assertDate(date)
  return insertOne({
    household_id: account.householdId,
    account_id: account.id,
    date,
    competence_month: month,
    amount_cents: -amountCents,
    type: 'expense',
    description,
    month_entry_id: monthEntryId,
  })
}

export type DailyExpense = {
  account: Account
  /** Positive cents; stored negative. */
  amountCents: number
  categoryId: string
  description: string
  /** 'YYYY-MM-DD'; defaults to today. The competence month is the date's month. */
  date?: string
}

/** Daily spending ("+ Gasto", T11): a categorized expense out of checking, outside the month plan. */
export async function createDailyExpense({
  account,
  amountCents,
  categoryId,
  description,
  date = localDate(),
}: DailyExpense): Promise<Transaction> {
  requireType(account, 'checking', 'Account')
  assertPositiveCents(amountCents)
  if (!categoryId) throw new Error('A daily expense needs a category')
  assertDate(date)
  return insertOne({
    household_id: account.householdId,
    account_id: account.id,
    date,
    competence_month: monthOf(date),
    amount_cents: -amountCents,
    type: 'expense',
    category_id: categoryId,
    description: description.trim() || null,
  })
}

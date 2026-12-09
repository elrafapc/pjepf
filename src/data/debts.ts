// Debts paid outside the cards (T16, ADR-033): the debt, its monthly outstanding balance as the
// bank reports it, and the payments linked to it. Payments are ordinary checking expenses created
// by paying a plan item linked to the debt (transactions.debt_id); nothing is computed or stored here.

import { isMonth, type Month } from '../domain/month.ts'
import { getClient } from './client.ts'
import { TRANSACTION_COLUMNS, toTransaction, type Transaction } from './transactions.ts'
import type { DebtBalanceRow, DebtRow, TransactionRow } from './types.ts'

export type Debt = {
  id: string
  householdId: string
  name: string
  creditor: string | null
  /** Original amount. */
  originalCents: number
  startMonth: Month
  installmentCents: number | null
  installmentCount: number | null
  archived: boolean
}

export type DebtBalanceEntry = {
  id: string
  debtId: string
  month: Month
  balanceCents: number
}

export type DebtInput = {
  name: string
  creditor?: string | null
  originalCents: number
  startMonth: Month
  installmentCents?: number | null
  installmentCount?: number | null
}

/** Thrown when the debt already has a balance for that month (one per month). */
export class DebtBalanceExistsError extends Error {
  constructor(month: Month) {
    super(`The debt already has a balance for ${month}`)
    this.name = 'DebtBalanceExistsError'
  }
}

const DEBT_COLUMNS =
  'id, household_id, name, creditor, total_cents, start_month, installment_cents, installment_count, archived, created_at'
const BALANCE_COLUMNS = 'id, household_id, debt_id, month, balance_cents, created_at'
const UNIQUE_VIOLATION = '23505'

function toDebt(row: DebtRow): Debt {
  return {
    id: row.id,
    householdId: row.household_id,
    name: row.name,
    creditor: row.creditor,
    originalCents: Number(row.total_cents),
    startMonth: row.start_month,
    installmentCents: row.installment_cents == null ? null : Number(row.installment_cents),
    installmentCount: row.installment_count ?? null,
    archived: row.archived,
  }
}

function toBalance(row: DebtBalanceRow): DebtBalanceEntry {
  return { id: row.id, debtId: row.debt_id, month: row.month, balanceCents: Number(row.balance_cents) }
}

function assertCents(value: number, what: string, { min }: { min: number }): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new Error(`Invalid ${what}: ${value} (expected integer cents${min > 0 ? ' above zero' : ''})`)
  }
}

function assertMonth(value: string): void {
  if (!isMonth(value)) throw new Error(`Invalid month: "${value}" (expected YYYY-MM-01)`)
}

/** Validates and turns the form's input into the columns saved. */
function debtColumns(input: DebtInput) {
  const name = input.name.trim()
  if (!name) throw new Error('Name is required')
  assertCents(input.originalCents, 'original amount', { min: 1 })
  assertMonth(input.startMonth)
  const installmentCents = input.installmentCents ?? null
  if (installmentCents !== null) assertCents(installmentCents, 'installment amount', { min: 1 })
  const installmentCount = input.installmentCount ?? null
  if (installmentCount !== null && (!Number.isSafeInteger(installmentCount) || installmentCount < 1)) {
    throw new Error(`Invalid number of installments: ${installmentCount}`)
  }
  return {
    name,
    creditor: input.creditor?.trim() || null,
    total_cents: input.originalCents,
    start_month: input.startMonth,
    installment_cents: installmentCents,
    installment_count: installmentCount,
  }
}

/** The household's debts (RLS), oldest first; archived ones only when asked. */
export async function listDebts({ includeArchived = false } = {}): Promise<Debt[]> {
  let query = getClient().from('debts').select(DEBT_COLUMNS)
  if (!includeArchived) query = query.eq('archived', false)
  const { data, error } = await query.order('created_at')
  if (error) throw new Error(`Failed to load debts: ${error.message}`)
  return ((data ?? []) as DebtRow[]).map(toDebt)
}

export async function getDebt(id: string): Promise<Debt> {
  const { data, error } = await getClient().from('debts').select(DEBT_COLUMNS).eq('id', id).single<DebtRow>()
  if (error) throw new Error(`Failed to load debt: ${error.message}`)
  return toDebt(data)
}

export async function createDebt(householdId: string, input: DebtInput): Promise<Debt> {
  const { data, error } = await getClient()
    .from('debts')
    .insert({ household_id: householdId, ...debtColumns(input) })
    .select(DEBT_COLUMNS)
    .single<DebtRow>()
  if (error) throw new Error(`Failed to create debt: ${error.message}`)
  return toDebt(data)
}

export async function updateDebt(id: string, input: DebtInput): Promise<Debt> {
  const { data, error } = await getClient()
    .from('debts')
    .update(debtColumns(input))
    .eq('id', id)
    .select(DEBT_COLUMNS)
    .single<DebtRow>()
  if (error) throw new Error(`Failed to update debt: ${error.message}`)
  return toDebt(data)
}

/** Archives a paid-off debt (or brings it back). Its history and payments stay. */
export async function setDebtArchived(id: string, archived: boolean): Promise<Debt> {
  const { data, error } = await getClient()
    .from('debts')
    .update({ archived })
    .eq('id', id)
    .select(DEBT_COLUMNS)
    .single<DebtRow>()
  if (error) throw new Error(`Failed to ${archived ? 'archive' : 'restore'} debt: ${error.message}`)
  return toDebt(data)
}

/** Every balance update of the household's debts, for the list. */
export async function listAllBalances(): Promise<DebtBalanceEntry[]> {
  const { data, error } = await getClient().from('debt_balances').select(BALANCE_COLUMNS).order('month')
  if (error) throw new Error(`Failed to load balances: ${error.message}`)
  return ((data ?? []) as DebtBalanceRow[]).map(toBalance)
}

/** One debt's balance updates, oldest month first. */
export async function listBalances(debtId: string): Promise<DebtBalanceEntry[]> {
  const { data, error } = await getClient()
    .from('debt_balances')
    .select(BALANCE_COLUMNS)
    .eq('debt_id', debtId)
    .order('month')
  if (error) throw new Error(`Failed to load balances: ${error.message}`)
  return ((data ?? []) as DebtBalanceRow[]).map(toBalance)
}

/** "Atualizar saldo do mês": the outstanding balance at the bank for a month, one per month. */
export async function createBalance(debt: Pick<Debt, 'id' | 'householdId'>, month: Month, balanceCents: number): Promise<DebtBalanceEntry> {
  assertMonth(month)
  assertCents(balanceCents, 'balance', { min: 0 })
  const { data, error } = await getClient()
    .from('debt_balances')
    .insert({ household_id: debt.householdId, debt_id: debt.id, month, balance_cents: balanceCents })
    .select(BALANCE_COLUMNS)
    .single<DebtBalanceRow>()
  if (error) {
    if (error.code === UNIQUE_VIOLATION) throw new DebtBalanceExistsError(month)
    throw new Error(`Failed to save balance: ${error.message}`)
  }
  return toBalance(data)
}

/** Changes the amount of an update; its month stays (delete and add again to move it). */
export async function updateBalance(id: string, balanceCents: number): Promise<DebtBalanceEntry> {
  assertCents(balanceCents, 'balance', { min: 0 })
  const { data, error } = await getClient()
    .from('debt_balances')
    .update({ balance_cents: balanceCents })
    .eq('id', id)
    .select(BALANCE_COLUMNS)
    .single<DebtBalanceRow>()
  if (error) throw new Error(`Failed to update balance: ${error.message}`)
  return toBalance(data)
}

export async function deleteBalance(id: string): Promise<void> {
  const { error } = await getClient().from('debt_balances').delete().eq('id', id)
  if (error) throw new Error(`Failed to delete balance: ${error.message}`)
}

/** Payments linked to the debt (paid plan items), newest first; amounts are negative (checking expenses). */
export async function listPayments(debtId: string): Promise<Transaction[]> {
  const { data, error } = await getClient()
    .from('transactions')
    .select(TRANSACTION_COLUMNS)
    .eq('debt_id', debtId)
    .order('date', { ascending: false })
    .order('created_at', { ascending: false })
  if (error) throw new Error(`Failed to load payments: ${error.message}`)
  return ((data ?? []) as TransactionRow[]).map(toTransaction)
}

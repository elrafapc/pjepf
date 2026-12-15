// Checking account, business account ("Conta PJ", ADR-031) and savings boxes ("caixinhas").
// Cards are created in src/data/cards.ts.
// The balance is never a column: the opening balance is set once, at creation, and every
// later change is a transaction (ADR-007). So there is no way to edit it here.

import { defaultAccountColor, isAccountColor, type AccountColor } from '../domain/accountColor.ts'
import { getClient } from './client.ts'
import { assertCents } from './recurring.ts'
import type { AccountRow, AccountType } from './types.ts'

export type Account = {
  id: string
  householdId: string
  type: AccountType
  name: string
  bank: string | null
  /** Signed cents. */
  openingBalanceCents: number
  openingDate: string
  goalCents: number | null
  /** Cards only. */
  closingDay: number | null
  /** Cards only. */
  dueDay: number | null
  archived: boolean
  /** Absent or null = the type's default (ADR-041). */
  color?: AccountColor | null
  /** The savings box that holds the emergency fund, at most one per household (ADR-056). */
  isEmergencyFund?: boolean
  /** The emergency fund's goal is kept equal to the suggestion. */
  followSuggestion?: boolean
  /** "Esta caixinha não rende": left out of the yield reminder. */
  noYield?: boolean
  /** Cards only: false = "Fora de uso" (ADR-061). Absent = in use. */
  inUse?: boolean
}

export type NewAccount = {
  type: Extract<AccountType, 'checking' | 'savings' | 'business'>
  name: string
  bank?: string | null
  /** Signed cents; a checking or business account may start overdrawn. */
  openingBalanceCents: number
  /** 'YYYY-MM-DD'; defaults to today in the database. */
  openingDate?: string
  /** Savings boxes only; null or 0 = no goal. */
  goalCents?: number | null
  /** Savings boxes only. */
  isEmergencyFund?: boolean
  /** Emergency fund only; on unless said otherwise (it is created from the suggestion). */
  followSuggestion?: boolean
}

/** Thrown when something needs the household's checking account and there is none yet. */
export class NoCheckingAccountError extends Error {
  constructor() {
    super('The household has no checking account')
    this.name = 'NoCheckingAccountError'
  }
}

/** Thrown when a business item is settled and the household has no Conta PJ yet (ADR-031). */
export class NoBusinessAccountError extends Error {
  constructor() {
    super('The household has no business account')
    this.name = 'NoBusinessAccountError'
  }
}

export const ACCOUNT_COLUMNS =
  'id, household_id, type, name, bank, opening_balance_cents, opening_date, goal_cents, closing_day, due_day, color, is_emergency_fund, follow_suggestion, no_yield, in_use, archived, created_at'

export function toAccount(row: AccountRow): Account {
  return {
    id: row.id,
    householdId: row.household_id,
    type: row.type,
    name: row.name,
    bank: row.bank,
    openingBalanceCents: Number(row.opening_balance_cents),
    openingDate: row.opening_date,
    goalCents: row.goal_cents === null ? null : Number(row.goal_cents),
    closingDay: row.closing_day ?? null,
    dueDay: row.due_day ?? null,
    archived: row.archived,
    color: isAccountColor(row.color) ? row.color : null,
    ...(row.is_emergency_fund && { isEmergencyFund: true }),
    ...(row.follow_suggestion && { followSuggestion: true }),
    ...(row.no_yield && { noYield: true }),
    ...(row.in_use === false && { inUse: false }),
  }
}

/** Active (not archived) accounts of the user's household (RLS), oldest first. */
export async function listAccounts(): Promise<Account[]> {
  const { data, error } = await getClient()
    .from('accounts')
    .select(ACCOUNT_COLUMNS)
    .eq('archived', false)
    .order('created_at')
  if (error) throw new Error(`Failed to load accounts: ${error.message}`)
  return ((data ?? []) as AccountRow[]).map(toAccount)
}

export async function getAccount(id: string): Promise<Account> {
  const { data, error } = await getClient().from('accounts').select(ACCOUNT_COLUMNS).eq('id', id).single<AccountRow>()
  if (error) throw new Error(`Failed to load account: ${error.message}`)
  return toAccount(data)
}

/** The household's first active account of a single-account type, or null. */
async function getSingleAccount(type: 'checking' | 'business'): Promise<Account | null> {
  const { data, error } = await getClient()
    .from('accounts')
    .select(ACCOUNT_COLUMNS)
    .eq('type', type)
    .eq('archived', false)
    .order('created_at')
    .limit(1)
    .maybeSingle<AccountRow>()
  if (error) throw new Error(`Failed to load ${type} account: ${error.message}`)
  return data ? toAccount(data) : null
}

/** The household's checking account, or null when it has none yet. */
export async function getCheckingAccount(): Promise<Account | null> {
  return getSingleAccount('checking')
}

/** The household's business account (Conta PJ), or null when it has none yet. */
export async function getBusinessAccount(): Promise<Account | null> {
  return getSingleAccount('business')
}

/** Like getBusinessAccount, but throws NoBusinessAccountError when there is none. */
export async function requireBusinessAccount(): Promise<Account> {
  const account = await getBusinessAccount()
  if (!account) throw new NoBusinessAccountError()
  return account
}

/** Like getCheckingAccount, but throws NoCheckingAccountError when there is none. */
export async function requireCheckingAccount(): Promise<Account> {
  const account = await getCheckingAccount()
  if (!account) throw new NoCheckingAccountError()
  return account
}

async function assertNoEmergencyFund(): Promise<void> {
  if ((await listAccounts()).some((account) => account.isEmergencyFund)) {
    throw new Error('The household already has an emergency fund')
  }
}

/** Creates the checking account or the business account (one each per household) or a savings box. */
export async function createAccount(householdId: string, input: NewAccount): Promise<Account> {
  const name = input.name.trim()
  if (!name) throw new Error('Name is required')
  if (!Number.isSafeInteger(input.openingBalanceCents)) {
    throw new Error(`Invalid opening balance: ${input.openingBalanceCents}`)
  }
  const goal = input.goalCents || null
  if (goal !== null) {
    assertCents(goal)
    if (input.type !== 'savings') throw new Error('Only a savings box has a goal')
  }
  if (input.type === 'checking' && (await getCheckingAccount())) {
    throw new Error('The household already has a checking account')
  }
  if (input.type === 'business' && (await getBusinessAccount())) {
    throw new Error('The household already has a business account')
  }
  if (input.isEmergencyFund) {
    if (input.type !== 'savings') throw new Error('Only a savings box can be the emergency fund')
    await assertNoEmergencyFund()
  }
  const { data, error } = await getClient()
    .from('accounts')
    .insert({
      household_id: householdId,
      type: input.type,
      name,
      bank: input.bank?.trim() || null,
      opening_balance_cents: input.openingBalanceCents,
      ...(input.openingDate && { opening_date: input.openingDate }),
      goal_cents: goal,
      color: defaultAccountColor(input.type),
      ...(input.isEmergencyFund && { is_emergency_fund: true, follow_suggestion: input.followSuggestion ?? true }),
    })
    .select(ACCOUNT_COLUMNS)
    .single<AccountRow>()
  if (error) throw new Error(`Failed to create account: ${error.message}`)
  return toAccount(data)
}

export type AccountEdit = {
  name: string
  bank: string | null
  color: AccountColor
  /** The emergency fund's box only. */
  followSuggestion?: boolean
  /** Savings boxes only. */
  noYield?: boolean
}

/** "Editar" of the checking account, the Conta PJ or a savings box. Balances are never edited. */
export async function updateAccount(id: string, edit: AccountEdit): Promise<Account> {
  const name = edit.name.trim()
  if (!name) throw new Error('Name is required')
  if (!isAccountColor(edit.color)) throw new Error(`Invalid color: ${edit.color}`)
  const { data, error } = await getClient()
    .from('accounts')
    .update({
      name,
      bank: edit.bank?.trim() || null,
      color: edit.color,
      ...(edit.followSuggestion !== undefined && { follow_suggestion: edit.followSuggestion }),
      ...(edit.noYield !== undefined && { no_yield: edit.noYield }),
    })
    .eq('id', id)
    .select(ACCOUNT_COLUMNS)
    .single<AccountRow>()
  if (error) throw new Error(`Failed to update account: ${error.message}`)
  return toAccount(data)
}

/** "Usar uma caixinha que já tenho": marks the box as the household's emergency fund (ADR-056). */
export async function markEmergencyFund(account: Account): Promise<Account> {
  if (account.type !== 'savings') throw new Error('Only a savings box can be the emergency fund')
  await assertNoEmergencyFund()
  return updateSavings(account, { is_emergency_fund: true })
}

/**
 * Changes a savings box's goal (positive cents). `followSuggestion` false stops an emergency fund
 * from following the suggestion (a goal typed by hand).
 */
export async function updateGoal(account: Account, goalCents: number, followSuggestion?: boolean): Promise<Account> {
  if (account.type !== 'savings') throw new Error('Only a savings box has a goal')
  assertCents(goalCents)
  if (goalCents === 0) throw new Error('Goal is required')
  return updateSavings(account, {
    goal_cents: goalCents,
    ...(followSuggestion !== undefined && { follow_suggestion: followSuggestion }),
  })
}

async function updateSavings(account: Account, values: Partial<AccountRow>): Promise<Account> {
  const { data, error } = await getClient()
    .from('accounts')
    .update(values)
    .eq('id', account.id)
    .select(ACCOUNT_COLUMNS)
    .single<AccountRow>()
  if (error) throw new Error(`Failed to update savings box: ${error.message}`)
  return toAccount(data)
}

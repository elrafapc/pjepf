// Budget groups (ADR-030) and what Mês → Plano needs to compute the budget and the month-end
// projection (ADR-025). A group's default and a month's own value are either a percent of the
// month's base (basis points, one decimal) or an amount (cents); allocations are never stored.

import {
  activeGroups,
  cardsDue,
  isBuiltInKind,
  savingsTransferred,
  TENTH,
  type BudgetGroup,
  type BudgetValue,
  type CardsDue,
  type MonthValue,
} from '../domain/budget.ts'
import { dailySpending } from '../domain/daily.ts'
import { addMonths, type Month } from '../domain/month.ts'
import { FULL_PERCENT } from '../domain/percent.ts'
import { listAccounts } from './accounts.ts'
import { isCard, listStatementTransactions } from './cards.ts'
import { getClient } from './client.ts'
import { assertMonth } from './recurring.ts'
import { getBalance, listTransactions } from './transactions.ts'
import type { BudgetGroupRow, BudgetMonthValueRow } from './types.ts'

const GROUP_COLUMNS = 'id, household_id, name, kind, default_type, default_value, sort, archived, created_at'
const VALUE_COLUMNS = 'id, household_id, month, budget_group_id, value_type, value, created_at'

function toGroup(row: BudgetGroupRow): BudgetGroup {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    defaultValue: { type: row.default_type, value: Number(row.default_value) },
    sort: row.sort,
    archived: row.archived,
  }
}

function toMonthValue(row: BudgetMonthValueRow): MonthValue {
  return { groupId: row.budget_group_id, value: { type: row.value_type, value: Number(row.value) } }
}

/** Throws unless the value is a percent with one decimal (0–100%) or non-negative integer cents. */
export function assertBudgetValue(value: BudgetValue): void {
  const ok =
    Number.isSafeInteger(value.value) &&
    value.value >= 0 &&
    (value.type === 'amount' || (value.type === 'percent' && value.value <= FULL_PERCENT && value.value % TENTH === 0))
  if (!ok) throw new Error(`Invalid budget value: ${value.value} (${value.type})`)
}

function cleanName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Name is required')
  return trimmed
}

/** The household's groups in display order, archived ones included. */
export async function listBudgetGroups(): Promise<BudgetGroup[]> {
  const { data, error } = await getClient().from('budget_groups').select(GROUP_COLUMNS).order('sort')
  if (error) throw new Error(`Failed to load budget groups: ${error.message}`)
  return ((data ?? []) as BudgetGroupRow[]).map(toGroup)
}

async function getGroup(id: string): Promise<BudgetGroup> {
  const { data, error } = await getClient()
    .from('budget_groups')
    .select(GROUP_COLUMNS)
    .eq('id', id)
    .single<BudgetGroupRow>()
  if (error) throw new Error(`Failed to load budget group: ${error.message}`)
  return toGroup(data)
}

export type NewBudgetGroup = { name: string; defaultValue: BudgetValue }

/** A custom group of items, placed after the others. */
export async function createBudgetGroup(householdId: string, input: NewBudgetGroup): Promise<BudgetGroup> {
  assertBudgetValue(input.defaultValue)
  const name = cleanName(input.name)
  const groups = await listBudgetGroups()
  const sort = groups.reduce((max, group) => Math.max(max, group.sort), 0) + 1
  const { data, error } = await getClient()
    .from('budget_groups')
    .insert({
      household_id: householdId,
      name,
      kind: 'items',
      default_type: input.defaultValue.type,
      default_value: input.defaultValue.value,
      sort,
    })
    .select(GROUP_COLUMNS)
    .single<BudgetGroupRow>()
  if (error) throw new Error(`Failed to create budget group: ${error.message}`)
  return toGroup(data)
}

export async function renameBudgetGroup(id: string, name: string): Promise<BudgetGroup> {
  const { data, error } = await getClient()
    .from('budget_groups')
    .update({ name: cleanName(name) })
    .eq('id', id)
    .select(GROUP_COLUMNS)
    .single<BudgetGroupRow>()
  if (error) throw new Error(`Failed to rename budget group: ${error.message}`)
  return toGroup(data)
}

/**
 * Hides a group of items from every month; its items fall back to their kind's default group.
 * Cartões, Dia a dia and Poupança can't be archived.
 */
export async function archiveBudgetGroup(id: string): Promise<void> {
  const group = await getGroup(id)
  if (isBuiltInKind(group.kind)) throw new Error(`"${group.name}" can't be archived`)
  const { error } = await getClient().from('budget_groups').update({ archived: true }).eq('id', id)
  if (error) throw new Error(`Failed to archive budget group: ${error.message}`)
}

/** "Planejamento padrão": each group's default (months with their own values keep them). */
export async function saveGroupDefaults(defaults: readonly MonthValue[]): Promise<void> {
  for (const entry of defaults) assertBudgetValue(entry.value)
  const results = await Promise.all(
    defaults.map((entry) =>
      getClient()
        .from('budget_groups')
        .update({ default_type: entry.value.type, default_value: entry.value.value })
        .eq('id', entry.groupId),
    ),
  )
  const failed = results.find((result) => result.error)
  if (failed?.error) throw new Error(`Failed to save budget defaults: ${failed.error.message}`)
}

/** The month's own values (groups without one follow their default). */
export async function getMonthValues(month: Month): Promise<MonthValue[]> {
  assertMonth(month)
  const { data, error } = await getClient().from('budget_month_values').select(VALUE_COLUMNS).eq('month', month)
  if (error) throw new Error(`Failed to load the month's budget: ${error.message}`)
  return ((data ?? []) as BudgetMonthValueRow[]).map(toMonthValue)
}

/** The own values of every month from `from` to `to`, both inclusive (Relatórios → Ano reads a year at once). */
export async function listMonthValuesBetween(from: Month, to: Month): Promise<{ month: Month; value: MonthValue }[]> {
  assertMonth(from)
  assertMonth(to)
  const { data, error } = await getClient()
    .from('budget_month_values')
    .select(VALUE_COLUMNS)
    .gte('month', from)
    .lte('month', to)
  if (error) throw new Error(`Failed to load the budget of the year: ${error.message}`)
  return ((data ?? []) as BudgetMonthValueRow[]).map((row) => ({ month: row.month, value: toMonthValue(row) }))
}

/** "Ajustar este mês": the month's value for every given group, in one request; other months keep theirs. */
export async function saveMonthValues(householdId: string, month: Month, values: readonly MonthValue[]): Promise<void> {
  assertMonth(month)
  for (const entry of values) assertBudgetValue(entry.value)
  const rows = values.map((entry) => ({
    household_id: householdId,
    month,
    budget_group_id: entry.groupId,
    value_type: entry.value.type,
    value: entry.value.value,
  }))
  const { error } = await getClient()
    .from('budget_month_values')
    .upsert(rows, { onConflict: 'household_id,month,budget_group_id' })
  if (error) throw new Error(`Failed to save the month's budget: ${error.message}`)
}

/** "Usar o planejamento padrão": drops the month's own values, so it follows the defaults again. */
export async function resetMonthValues(month: Month): Promise<void> {
  assertMonth(month)
  const { error } = await getClient().from('budget_month_values').delete().eq('month', month)
  if (error) throw new Error(`Failed to reset the month's budget: ${error.message}`)
}

export type BudgetMonth = {
  /** Every group of the household, archived ones included (buildBudget leaves them out). */
  groups: BudgetGroup[]
  monthValues: MonthValue[]
  /** Null when the household has no checking account yet. */
  checkingBalanceCents: number | null
  dailySpentCents: number
  savingsTransferredCents: number
  /** Statements due in the month on the active cards (the ones Mês → Cartões shows). */
  cards: CardsDue
}

/**
 * Everything Mês → Plano reads besides the month's items: groups and the month's values, the
 * checking balance now, the month's daily spending and savings deposits, and the card statements due.
 */
export async function getBudgetMonth(month: Month): Promise<BudgetMonth> {
  assertMonth(month)
  const [groups, monthValues, accounts, monthTransactions, statementTransactions] = await Promise.all([
    listBudgetGroups(),
    getMonthValues(month),
    listAccounts(),
    listTransactions({ from: month, before: addMonths(month, 1) }),
    listStatementTransactions(month),
  ])
  const checking = accounts.find((account) => account.type === 'checking') ?? null
  const savingsIds = accounts.filter((account) => account.type === 'savings').map((account) => account.id)
  const cardIds = accounts.filter(isCard).map((account) => account.id)
  return {
    groups,
    monthValues,
    checkingBalanceCents: checking ? await getBalance(checking) : null,
    dailySpentCents: checking ? dailySpending(monthTransactions, month, checking.id) : 0,
    savingsTransferredCents: savingsTransferred(monthTransactions, savingsIds, month),
    cards: cardsDue(statementTransactions, cardIds, month),
  }
}

/** Active groups of items, for the "Grupo do plano" select. */
export async function listItemGroups(): Promise<BudgetGroup[]> {
  return activeGroups(await listBudgetGroups()).filter((group) => group.kind === 'items')
}

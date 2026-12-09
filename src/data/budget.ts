// Budget percentages (ADR-010) and what Mês → Plano needs to compute the budget and the
// month-end projection (ADR-025). Percentages are stored as numeric(5,2) percent (28.00) in
// budget_percentages and handled as basis points (2800) everywhere else. A month null row is
// the household's default; a month row overrides it for that month only. Both are saved as a
// full set of six groups adding up to 100%.

import {
  BUDGET_GROUPS,
  cardsDue,
  isValidPercentages,
  resolvePercentages,
  savingsTransferred,
  type BudgetGroup,
  type CardsDue,
  type PercentageRow,
  type PercentageSource,
  type Percentages,
} from '../domain/budget.ts'
import { dailySpending, monthEnvelope } from '../domain/daily.ts'
import { addMonths, type Month } from '../domain/month.ts'
import { listAccounts } from './accounts.ts'
import { isCard, listStatementTransactions } from './cards.ts'
import { getClient } from './client.ts'
import { assertMonth } from './recurring.ts'
import { getBalance, listTransactions } from './transactions.ts'
import type { BudgetPercentageRow, MonthSettingsRow } from './types.ts'

type Row = Pick<BudgetPercentageRow, 'month' | 'budget_group' | 'percent'>

const COLUMNS = 'month, budget_group, percent'

function toRow(row: Row): PercentageRow {
  return { month: row.month, group: row.budget_group, percent: Math.round(Number(row.percent) * 100) }
}

async function listRows(month: Month | null): Promise<PercentageRow[]> {
  let query = getClient().from('budget_percentages').select(COLUMNS)
  query = month === null ? query.is('month', null) : query.or(`month.is.null,month.eq.${month}`)
  const { data, error } = await query
  if (error) throw new Error(`Failed to load budget percentages: ${error.message}`)
  return ((data ?? []) as Row[]).map(toRow)
}

export type ResolvedPercentages = { percentages: Percentages; source: PercentageSource }

/** The month's percentages: its override, else the household's default, else the built-in one. */
export async function getMonthPercentages(month: Month): Promise<ResolvedPercentages> {
  assertMonth(month)
  return resolvePercentages(await listRows(month), month)
}

/** The household's default percentages ("Planejamento padrão"), or the built-in ones. */
export async function getDefaultPercentages(): Promise<ResolvedPercentages> {
  return resolvePercentages(await listRows(null), null)
}

async function savePercentages(householdId: string, month: Month | null, percentages: Percentages): Promise<void> {
  if (!isValidPercentages(percentages)) throw new Error('Budget percentages must add up to 100%')
  const rows = BUDGET_GROUPS.map((group: BudgetGroup) => ({
    household_id: householdId,
    month,
    budget_group: group,
    percent: percentages[group] / 100,
  }))
  // One request, so the six groups are saved together (the unique key treats a null month as equal).
  const { error } = await getClient()
    .from('budget_percentages')
    .upsert(rows, { onConflict: 'household_id,month,budget_group' })
  if (error) throw new Error(`Failed to save budget percentages: ${error.message}`)
}

/** "Ajustar % deste mês": the month's own percentages; other months keep theirs. */
export async function saveMonthPercentages(householdId: string, month: Month, percentages: Percentages): Promise<void> {
  assertMonth(month)
  await savePercentages(householdId, month, percentages)
}

/** Drops the month's override, so it follows the household's default again. */
export async function resetMonthPercentages(month: Month): Promise<void> {
  assertMonth(month)
  const { error } = await getClient().from('budget_percentages').delete().eq('month', month)
  if (error) throw new Error(`Failed to reset budget percentages: ${error.message}`)
}

/** "Planejamento padrão": the household's default; months with an override keep it. */
export async function saveDefaultPercentages(householdId: string, percentages: Percentages): Promise<void> {
  await savePercentages(householdId, null, percentages)
}

/** The month's own envelope, or null when it uses the household's (ADR-020). */
export async function getMonthEnvelopeOverride(month: Month): Promise<number | null> {
  assertMonth(month)
  const { data, error } = await getClient()
    .from('month_settings')
    .select('envelope_cents')
    .eq('month', month)
    .maybeSingle<Pick<MonthSettingsRow, 'envelope_cents'>>()
  if (error) throw new Error(`Failed to load month settings: ${error.message}`)
  return data?.envelope_cents == null ? null : Number(data.envelope_cents)
}

export type BudgetMonth = ResolvedPercentages & {
  envelopeCents: number
  /** Null when the household has no checking account yet. */
  checkingBalanceCents: number | null
  dailySpentCents: number
  savingsTransferredCents: number
  /** Statements due in the month on the active cards (the ones Mês → Cartões shows). */
  cards: CardsDue
}

/**
 * Everything Mês → Plano reads besides the month's items: percentages, envelope, checking
 * balance now, the month's daily spending and savings deposits, and the card statements due.
 */
export async function getBudgetMonth(month: Month, householdEnvelopeCents: number): Promise<BudgetMonth> {
  assertMonth(month)
  const [resolved, envelopeOverride, accounts, monthTransactions, statementTransactions] = await Promise.all([
    getMonthPercentages(month),
    getMonthEnvelopeOverride(month),
    listAccounts(),
    listTransactions({ from: month, before: addMonths(month, 1) }),
    listStatementTransactions(month),
  ])
  const checking = accounts.find((account) => account.type === 'checking') ?? null
  const savingsIds = accounts.filter((account) => account.type === 'savings').map((account) => account.id)
  const cardIds = accounts.filter(isCard).map((account) => account.id)
  return {
    ...resolved,
    envelopeCents: monthEnvelope(householdEnvelopeCents, envelopeOverride),
    checkingBalanceCents: checking ? await getBalance(checking) : null,
    dailySpentCents: checking ? dailySpending(monthTransactions, month, checking.id) : 0,
    savingsTransferredCents: savingsTransferred(monthTransactions, savingsIds, month),
    cards: cardsDue(statementTransactions, cardIds, month),
  }
}

// What the "Fundo de emergência" sheet and notice read and save (P-9, ADR-056). The cost and the
// suggestion are computed (src/domain/emergencyFund.ts); stored are only the months to cover, the
// suggestion last seen and, for a reserve that follows it, the box's goal.

import { buildBudget } from '../domain/budget.ts'
import {
  costAsOf,
  defaultCoverage,
  isCoverageMonths,
  monthsForCost,
  personalCost,
  planCost,
  suggestedFund,
  TREND_MONTHS,
  type CostTransaction,
  type CoverageMonths,
  type LastNotified,
  type MonthlyCost,
} from '../domain/emergencyFund.ts'
import { addMonths, currentMonth, type Month } from '../domain/month.ts'
import type { IncomeProfile } from '../domain/onboarding.ts'
import { listAccounts, updateGoal, type Account } from './accounts.ts'
import { getBudgetMonth } from './budget.ts'
import { getClient } from './client.ts'
import { getMonth } from './monthEntries.ts'
import { TRANSACTION_COLUMNS, toTransaction } from './transactions.ts'
import type { AccountType, TransactionRow } from './types.ts'

export type EmergencyFundFacts = {
  cost: MonthlyCost
  /** The cost as of 3 months ago; months = 0 when no month was closed by then. */
  pastCost: MonthlyCost
  /** Null = never asked. */
  profile: IncomeProfile | null
  /** What the household picked; null = follows the profile. */
  coverage: CoverageMonths | null
  /** Null until there is a suggestion to remember. */
  lastNotified: LastNotified | null
}

type SettingsRow = {
  id: string
  income_profile: IncomeProfile | null
  emergency_fund_months: number | null
  last_notified_suggestion: number | string | null
  last_notified_at: string | null
  last_notified_months: number | null
}

type Settings = Pick<EmergencyFundFacts, 'profile' | 'coverage' | 'lastNotified'> & { householdId: string | null }

async function getSettings(): Promise<Settings> {
  const { data, error } = await getClient()
    .from('households')
    .select('id, income_profile, emergency_fund_months, last_notified_suggestion, last_notified_at, last_notified_months')
    .order('created_at')
    .limit(1)
    .maybeSingle<SettingsRow>()
  if (error) throw new Error(`Failed to load the emergency fund settings: ${error.message}`)
  const months = data?.emergency_fund_months
  const notifiedMonths = data?.last_notified_months
  return {
    householdId: data?.id ?? null,
    profile: data?.income_profile ?? null,
    coverage: isCoverageMonths(months) ? months : null,
    lastNotified:
      data?.last_notified_suggestion != null && data.last_notified_at
        ? {
            suggestionCents: Number(data.last_notified_suggestion),
            at: data.last_notified_at,
            months: isCoverageMonths(notifiedMonths) ? notifiedMonths : null,
          }
        : null,
  }
}

/** Every month flagged closed (ADR-032). */
export async function listClosedMonths(): Promise<Month[]> {
  const { data, error } = await getClient().from('month_settings').select('month, closed_at')
  if (error) throw new Error(`Failed to load the closed months: ${error.message}`)
  return ((data ?? []) as { month: Month; closed_at: string | null }[])
    .filter((row) => row.closed_at !== null)
    .map((row) => row.month)
}

/** What the month's cost may count: checking expenses of the month and what its card statements hold. */
async function listCostTransactions(month: Month, checkingId: string | null, cardIds: readonly string[]): Promise<CostTransaction[]> {
  const select = () => getClient().from('transactions').select(TRANSACTION_COLUMNS)
  const [checking, cards] = await Promise.all([
    checkingId === null
      ? { data: [], error: null }
      : select().eq('account_id', checkingId).eq('type', 'expense').eq('competence_month', month),
    cardIds.length === 0 ? { data: [], error: null } : select().in('account_id', cardIds).eq('invoice_month', month),
  ])
  const error = checking.error ?? cards.error
  if (error) throw new Error(`Failed to load the month's spending: ${error.message}`)
  return [...(checking.data ?? []), ...(cards.data ?? [])].map((row) => toTransaction(row as TransactionRow))
}

/** Personal cost of each month, in the given order. */
async function listMonthCosts(months: readonly Month[]): Promise<number[]> {
  if (months.length === 0) return []
  const client = getClient()
  const [accounts, entries] = await Promise.all([
    // Archived cards included: what was spent on them was spent.
    client.from('accounts').select('id, type').in('type', ['checking', 'card']),
    client.from('month_entries').select('id').eq('kind', 'fixed').in('month', months),
  ])
  const error = accounts.error ?? entries.error
  if (error) throw new Error(`Failed to load the closed months' spending: ${error.message}`)
  const rows = (accounts.data ?? []) as { id: string; type: AccountType }[]
  const checkingId = rows.find((row) => row.type === 'checking')?.id ?? null
  const cardIds = rows.filter((row) => row.type === 'card').map((row) => row.id)
  const fixedEntryIds = new Set(((entries.data ?? []) as { id: string }[]).map((row) => row.id))
  return Promise.all(
    months.map(async (month) =>
      personalCost({ transactions: await listCostTransactions(month, checkingId, cardIds), checkingId, cardIds, fixedEntryIds }, month),
    ),
  )
}

/** Fixos + Dia a dia + Cartões of the month's plan, as Mês → Plano computes it. */
async function getPlanCost(month: Month): Promise<number> {
  const [items, budgetMonth] = await Promise.all([getMonth(month), getBudgetMonth(month)])
  return planCost(buildBudget({ ...budgetMonth, items }), budgetMonth.groups)
}

async function load(today: Month): Promise<EmergencyFundFacts & { householdId: string | null }> {
  const [settings, closed] = await Promise.all([getSettings(), listClosedMonths()])
  const past = addMonths(today, -TREND_MONTHS)
  const months = [...new Set([...monthsForCost(closed, today), ...monthsForCost(closed, past)])]
  const amounts = await listMonthCosts(months)
  const costs = new Map(months.map((month, index) => [month, amounts[index] ?? 0]))
  const fromPlan = costAsOf(closed, costs, today).months === 0
  const planCents = fromPlan ? await getPlanCost(today) : 0
  return { ...settings, cost: costAsOf(closed, costs, today, planCents), pastCost: costAsOf(closed, costs, past) }
}

export async function getEmergencyFund(today: Month = currentMonth()): Promise<EmergencyFundFacts> {
  const { cost, pastCost, profile, coverage, lastNotified } = await load(today)
  return { cost, pastCost, profile, coverage, lastNotified }
}

export type EmergencyFundState = EmergencyFundFacts & {
  months: CoverageMonths
  suggestionCents: number
  /** The marked box, with the goal it has after this call. */
  box: Account | null
  /** This call rewrote the box's goal. */
  goalUpdated: boolean
}

async function writeSeen(householdId: string, suggestionCents: number, months: CoverageMonths, now: Date): Promise<void> {
  const { error } = await getClient()
    .from('households')
    .update({ last_notified_suggestion: suggestionCents, last_notified_at: now.toISOString(), last_notified_months: months })
    .eq('id', householdId)
  if (error) throw new Error(`Failed to save the suggestion seen: ${error.message}`)
}

/**
 * Computes the suggestion and applies what depends on it: a reserve that follows it gets it as its
 * goal, and a household with nothing remembered yet starts from it. A failed write is only logged:
 * the next call tries again.
 */
export async function syncEmergencyFund(today: Month = currentMonth(), now: Date = new Date()): Promise<EmergencyFundState> {
  const [{ householdId, ...facts }, accounts] = await Promise.all([load(today), listAccounts()])
  const months = facts.coverage ?? defaultCoverage(facts.profile)
  const suggestionCents = suggestedFund(facts.cost.cents, months)
  let box = accounts.find((account) => account.isEmergencyFund) ?? null
  let goalUpdated = false
  if (box?.followSuggestion && suggestionCents > 0 && box.goalCents !== suggestionCents) {
    try {
      box = await updateGoal(box, suggestionCents)
      goalUpdated = true
    } catch (error) {
      console.error(error)
    }
  }
  if (!facts.lastNotified && householdId && suggestionCents > 0) {
    await writeSeen(householdId, suggestionCents, months, now).catch((error: unknown) => console.error(error))
  }
  return { ...facts, months, suggestionCents, box, goalUpdated }
}

/** The accounts with a following reserve's goal up to date. Reads nothing when none follows. */
export async function withFollowedGoal(accounts: Account[]): Promise<Account[]> {
  if (!accounts.some((account) => account.followSuggestion)) return accounts
  try {
    const { box } = await syncEmergencyFund()
    return accounts.map((account) => (account.id === box?.id ? box : account))
  } catch (error) {
    console.error(error)
    return accounts
  }
}

const seenListeners = new Set<() => void>()

/** Tells when the suggestion was seen, so the notice leaves "Pendências" at once. */
export function onSuggestionSeen(listener: () => void): () => void {
  seenListeners.add(listener)
  return () => {
    seenListeners.delete(listener)
  }
}

/** Opening the sheet counts as having seen the suggestion. */
export async function markSuggestionSeen(
  householdId: string,
  suggestionCents: number,
  months: CoverageMonths,
  now: Date = new Date(),
): Promise<void> {
  if (suggestionCents <= 0) return
  await writeSeen(householdId, suggestionCents, months, now)
  seenListeners.forEach((listener) => listener())
}

/** The months to cover, for the whole household. */
export async function saveCoverage(householdId: string, months: CoverageMonths): Promise<void> {
  if (!isCoverageMonths(months)) throw new Error(`Invalid coverage: ${String(months)}`)
  const { error } = await getClient().from('households').update({ emergency_fund_months: months }).eq('id', householdId)
  if (error) throw new Error(`Failed to save the months to cover: ${error.message}`)
}

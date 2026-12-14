// Emergency fund suggestion (P-9, ADR-056). Pure: everything comes from the arguments.
//
//   a month's cost  = what the household spent on itself in it, each expense once:
//                     fixed expenses paid from checking + daily spending (ADR-020), by competence
//                     month, + card purchases by statement month (each installment on its own
//                     statement; a pre-loaded statement is purchases known only by their total)
//     left out      = every transfer (savings boxes, statement payments, Conta PJ → checking), the
//                     Conta PJ's costs, other outflows and "não identificado" adjustments
//   monthly cost    = median of the last 6 closed months that have spending; with none, the current
//                     month's plan (Fixos + Dia a dia + Cartões)
//   suggestion      = monthly cost × months to cover, rounded up to the next R$ 100
//   trend           = the same cost as of 3 months ago (only closed months up to then), against now
//   notice          = the suggestion moved 10% or more from the one last seen, 30 days or more ago

import { defaultItemGroupId, type Budget, type BudgetGroup } from './budget.ts'
import { isDailySpending, type DailyTransaction } from './daily.ts'
import { roundHalfUp } from './money.ts'
import { compareMonths, type Month } from './month.ts'
import type { IncomeProfile } from './onboarding.ts'
import { hasBusiness } from './profile.ts'

/** Closed months the median looks at. */
export const COST_MONTHS = 6

export const COVERAGE_OPTIONS = [3, 6, 12] as const
export type CoverageMonths = (typeof COVERAGE_OPTIONS)[number]

/** How far back the trend looks. */
export const TREND_MONTHS = 3
/** The suggestion has to move this much, and this long after it was last seen, to be announced. */
export const NOTICE_CHANGE_PERCENT = 10
export const NOTICE_INTERVAL_DAYS = 30

/** R$ 100, in cents. */
const SUGGESTION_STEP = 100_00

export function isCoverageMonths(value: unknown): value is CoverageMonths {
  return (COVERAGE_OPTIONS as readonly unknown[]).includes(value)
}

/** Months to cover until the household picks: business income varies more than a salary. */
export function defaultCoverage(profile: IncomeProfile | null): CoverageMonths {
  return hasBusiness(profile) ? 12 : 6
}

/** The closed months the median uses: the latest ones, never a month still ahead. */
export function monthsForCost(closedMonths: readonly Month[], current: Month): Month[] {
  return closedMonths
    .filter((month) => compareMonths(month, current) <= 0)
    .sort((a, b) => compareMonths(b, a))
    .slice(0, COST_MONTHS)
}

export type CostTransaction = DailyTransaction & {
  /** Card only: the statement (by due month) it belongs to. */
  invoiceMonth: Month | null
}

type CostInput = {
  transactions: readonly CostTransaction[]
  /** Null when the household has no checking account. */
  checkingId: string | null
  cardIds: readonly string[]
  /** Month entries of fixed expenses: what tells them from other plan items. */
  fixedEntryIds: ReadonlySet<string>
}

/** The month the transaction's cost belongs to; null when it is not personal spending. */
function costMonth(transaction: CostTransaction, { checkingId, cardIds, fixedEntryIds }: Omit<CostInput, 'transactions'>): Month | null {
  if (cardIds.includes(transaction.accountId)) {
    const purchase = transaction.type === 'expense' || transaction.type === 'preloaded_statement'
    return purchase ? transaction.invoiceMonth : null
  }
  if (checkingId === null || transaction.accountId !== checkingId) return null
  const fixed =
    transaction.type === 'expense' && transaction.monthEntryId !== null && fixedEntryIds.has(transaction.monthEntryId)
  return fixed || isDailySpending(transaction, checkingId) ? transaction.competenceMonth : null
}

/** Positive cents the household spent on itself in the month. */
export function personalCost(input: CostInput, month: Month): number {
  return input.transactions.reduce(
    (total, transaction) => (costMonth(transaction, input) === month ? total - transaction.amountCents : total),
    0,
  )
}

/** The middle value (the average of the two middle ones, half up); null for an empty list. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle]! : roundHalfUp((sorted[middle - 1]! + sorted[middle]!) / 2)
}

/**
 * Fixos + Dia a dia + Cartões of a month's plan. Each group counts the larger of what it was given
 * and what is already committed in it, so a plan not filled in, or short, does not lower the cost.
 */
export function planCost(budget: Pick<Budget, 'rows'>, groups: readonly BudgetGroup[]): number {
  const fixedId = defaultItemGroupId('fixed', groups)
  return budget.rows
    .filter(({ group }) => group.id === fixedId || group.kind === 'daily' || group.kind === 'cards')
    .reduce((total, row) => total + Math.max(row.allocatedCents, row.plannedCents), 0)
}

export type MonthlyCost = {
  cents: number
  /** Closed months behind the median; 0 = it comes from the current month's plan. */
  months: number
}

/** Median of the months' costs (a month with no spending has no data), else the plan's. */
export function monthlyCost(monthCosts: readonly number[], planCents: number): MonthlyCost {
  const spent = monthCosts.filter((cents) => cents > 0)
  const middle = median(spent)
  return middle === null ? { cents: Math.max(planCents, 0), months: 0 } : { cents: middle, months: spent.length }
}

/** Cost × months, rounded up to the next R$ 100. */
export function suggestedFund(monthlyCostCents: number, coverage: CoverageMonths): number {
  return Math.ceil((monthlyCostCents * coverage) / SUGGESTION_STEP) * SUGGESTION_STEP
}

/**
 * The monthly cost as known in `asOf`: the closed months up to it, else `planCents`. Nothing is
 * stored: the past is computed again from the same months.
 */
export function costAsOf(
  closedMonths: readonly Month[],
  costByMonth: ReadonlyMap<Month, number>,
  asOf: Month,
  planCents = 0,
): MonthlyCost {
  return monthlyCost(
    monthsForCost(closedMonths, asOf).map((month) => costByMonth.get(month) ?? 0),
    planCents,
  )
}

/** Signed change from `from` (positive) to `to`, in whole percent, half away from zero. */
export function percentChange(from: number, to: number): number {
  return roundHalfUp(((to - from) * 100) / from)
}

export type FundTrend = {
  pastCents: number
  nowCents: number
  /** Of the suggestion. */
  percent: number
  /** Of the monthly cost: the reason. */
  costPercent: number
}

/** Both suggestions with the months covered today, so only the cost explains the difference. */
export function fundTrend(past: MonthlyCost, now: MonthlyCost, coverage: CoverageMonths): FundTrend | null {
  // Without closed months on both sides there is nothing comparable.
  if (past.months === 0 || now.months === 0) return null
  const pastCents = suggestedFund(past.cents, coverage)
  const nowCents = suggestedFund(now.cents, coverage)
  return { pastCents, nowCents, percent: percentChange(pastCents, nowCents), costPercent: percentChange(past.cents, now.cents) }
}

/** The suggestion the household last saw. */
export type LastNotified = {
  suggestionCents: number
  /** ISO timestamp. */
  at: string
  months: CoverageMonths | null
}

export function shouldNotifySuggestion(last: LastNotified | null, suggestionCents: number, now: Date): boolean {
  if (!last || suggestionCents <= 0) return false
  const waited = now.getTime() - Date.parse(last.at) >= NOTICE_INTERVAL_DAYS * 86_400_000
  return waited && Math.abs(suggestionCents - last.suggestionCents) * 100 >= last.suggestionCents * NOTICE_CHANGE_PERCENT
}

export type SuggestionChange = {
  /** Signed whole percent against the last one seen. */
  percent: number
} & ({ reason: 'cost' } | { reason: 'coverage'; from: CoverageMonths; to: CoverageMonths })

/** With the same months covered, what moved the suggestion is the cost. */
export function suggestionChange(last: LastNotified, suggestionCents: number, coverage: CoverageMonths): SuggestionChange {
  const percent = percentChange(last.suggestionCents, suggestionCents)
  return last.months !== null && last.months !== coverage
    ? { percent, reason: 'coverage', from: last.months, to: coverage }
    : { percent, reason: 'cost' }
}

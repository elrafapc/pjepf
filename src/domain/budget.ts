// Percentage budget of a month (ADR-010, ADR-026). Pure: everything comes from the arguments.
//
//   base             = planned personal income (owner's salary + net profit, src/domain/business.ts)
//   allocated        = group % × base, rounded half up (0 when the base is not positive)
//   planned / paid   per group:
//     fixed, contributions, other  outflow items of that group (outflowGroup): all / marked paid
//     cards                        statements due in the month (ADR-008): total / payments made
//     daily                        the month's envelope / daily spending (ADR-020)
//     savings                      allocated (the target is the plan) / transfers checking → savings boxes
//   leftover         = allocated − planned (negative = overspend, the group shows an alert)
//   economic balance = personal income − total planned
//
// Contributions is shown only when the month has contribution items; otherwise its % is
// "Não destinado" (unallocated) and it plans nothing (ADR-026).
// Percentages are basis points (2800 = 28%) and must add up to 100% (FULL_PERCENT).

import { personalIncome } from './business.ts'
import { statementSummary, type CardTransaction } from './installments.ts'
import { compareMonths, type Month } from './month.ts'
import { isOutflow, outflowGroup } from './outflows.ts'
import { FULL_PERCENT, percentOf } from './percent.ts'
import type { MonthItem } from './recurrence.ts'

export type BudgetGroup = 'fixed' | 'cards' | 'daily' | 'contributions' | 'savings' | 'other'

/** Display order. */
export const BUDGET_GROUPS: readonly BudgetGroup[] = ['fixed', 'cards', 'daily', 'contributions', 'savings', 'other']

/** Basis points per group. */
export type Percentages = Record<BudgetGroup, number>

export const DEFAULT_PERCENTAGES: Readonly<Percentages> = {
  fixed: 2800,
  cards: 2500,
  daily: 2200,
  contributions: 1000,
  savings: 1500,
  other: 0,
}

export function percentagesTotal(percentages: Percentages): number {
  return BUDGET_GROUPS.reduce((total, group) => total + percentages[group], 0)
}

/** Every group a whole number of basis points between 0 and 100%, adding up to exactly 100%. */
export function isValidPercentages(percentages: Percentages): boolean {
  return (
    BUDGET_GROUPS.every((group) => {
      const value = percentages[group]
      return Number.isInteger(value) && value >= 0 && value <= FULL_PERCENT
    }) && percentagesTotal(percentages) === FULL_PERCENT
  )
}

/** "28" → 2800, "12,5" → 1250, "0" → 0. Null when not a percent between 0 and 100. */
export function parseBudgetPercent(input: string): number | null {
  const match = /^(\d{1,3})(?:[,.](\d{0,2}))?\s*%?$/.exec(input.trim())
  if (!match) return null
  const basisPoints = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return basisPoints <= FULL_PERCENT ? basisPoints : null
}

export type PercentageRow = { month: Month | null; group: BudgetGroup; percent: number }
/** Where a month's percentages came from: its own override, the household's default, or the built-in one. */
export type PercentageSource = 'month' | 'global' | 'default'

/**
 * A month's percentages: the month's own rows when it has any (override), else the household's
 * global rows (month null), else DEFAULT_PERCENTAGES. A group missing from the chosen level
 * falls back to the next one. Rows of other months are ignored.
 */
export function resolvePercentages(
  rows: readonly PercentageRow[],
  month: Month | null,
): { percentages: Percentages; source: PercentageSource } {
  const global = rows.filter((row) => row.month === null)
  const own = month === null ? [] : rows.filter((row) => row.month !== null && compareMonths(row.month, month) === 0)
  const percentages = { ...DEFAULT_PERCENTAGES }
  for (const row of [...global, ...own]) percentages[row.group] = row.percent
  const source: PercentageSource = own.length > 0 ? 'month' : global.length > 0 ? 'global' : 'default'
  return { percentages, source }
}

export type CardsDue = {
  /** What the statements due in the month charge. */
  totalCents: number
  /** Payments made against them. */
  paidCents: number
  /** What is still to pay on them (never below 0 per statement). */
  remainingCents: number
}

/** Statements due in the month across the given cards (ADR-008); other accounts and statements are ignored. */
export function cardsDue(
  transactions: readonly (CardTransaction & { accountId: string })[],
  cardIds: readonly string[],
  month: Month,
): CardsDue {
  const due: CardsDue = { totalCents: 0, paidCents: 0, remainingCents: 0 }
  for (const cardId of cardIds) {
    const summary = statementSummary(
      transactions.filter((transaction) => transaction.accountId === cardId),
      month,
    )
    due.totalCents += Math.max(summary.totalCents, 0)
    due.paidCents += summary.paidCents
    due.remainingCents += summary.remainingCents
  }
  return due
}

export type SavingsTransaction = { accountId: string; type: string; amountCents: number; competenceMonth: Month }

/**
 * Cents moved into savings boxes in the month: the savings leg of a deposit (a positive transfer
 * on a savings box). Yields and withdrawals do not count.
 */
export function savingsTransferred(
  transactions: readonly SavingsTransaction[],
  savingsAccountIds: readonly string[],
  month: Month,
): number {
  return transactions.reduce(
    (total, transaction) =>
      savingsAccountIds.includes(transaction.accountId) &&
      transaction.type === 'transfer' &&
      transaction.amountCents > 0 &&
      compareMonths(transaction.competenceMonth, month) === 0
        ? total + transaction.amountCents
        : total,
    0,
  )
}

export type BudgetItem = Pick<MonthItem, 'kind' | 'amountCents' | 'status' | 'isOwnerSalary' | 'budgetGroup'>

export type BudgetInput = {
  /** The month's items, as buildMonth returns them. */
  items: readonly BudgetItem[]
  percentages: Percentages
  envelopeCents: number
  dailySpentCents: number
  cards: Pick<CardsDue, 'totalCents' | 'paidCents'>
  savingsTransferredCents: number
}

export type BudgetRow = {
  group: BudgetGroup
  /** Basis points. */
  percent: number
  allocatedCents: number
  plannedCents: number
  paidCents: number
  /** allocated − planned; negative = overspend. */
  leftoverCents: number
  /** planned > allocated. */
  over: boolean
}

export type Budget = {
  /** Planned personal income. */
  baseCents: number
  /** Groups in display order; contributions only when the month has contribution items. */
  rows: BudgetRow[]
  /** The contributions % when it is hidden ("Não destinado"); null when shown or 0%. */
  unallocated: { percent: number; cents: number } | null
  totalPlannedCents: number
  /** Personal income − total planned. */
  economicBalanceCents: number
}

export function hasContributions(items: readonly Pick<BudgetItem, 'kind' | 'budgetGroup'>[]): boolean {
  return items.some((item) => isOutflow(item) && outflowGroup(item) === 'contributions')
}

export function buildBudget(input: BudgetInput): Budget {
  const baseCents = personalIncome(input.items)
  const outflows = input.items.filter(isOutflow)
  const showContributions = hasContributions(input.items)

  const outflowTotals = (group: BudgetGroup) => {
    let planned = 0
    let paid = 0
    for (const item of outflows) {
      if (outflowGroup(item) !== group) continue
      planned += item.amountCents
      if (item.status === 'done') paid += item.amountCents
    }
    return { planned, paid }
  }

  const rows: BudgetRow[] = []
  let unallocated: Budget['unallocated'] = null
  for (const group of BUDGET_GROUPS) {
    const percent = input.percentages[group]
    const allocatedCents = percentOf(baseCents, percent)
    if (group === 'contributions' && !showContributions) {
      if (percent > 0) unallocated = { percent, cents: allocatedCents }
      continue
    }
    let planned: number
    let paid: number
    if (group === 'cards') {
      planned = input.cards.totalCents
      paid = input.cards.paidCents
    } else if (group === 'daily') {
      planned = input.envelopeCents
      paid = input.dailySpentCents
    } else if (group === 'savings') {
      planned = allocatedCents
      paid = input.savingsTransferredCents
    } else {
      ;({ planned, paid } = outflowTotals(group))
    }
    rows.push({
      group,
      percent,
      allocatedCents,
      plannedCents: planned,
      paidCents: paid,
      leftoverCents: allocatedCents - planned,
      over: planned > allocatedCents,
    })
  }

  const totalPlannedCents = rows.reduce((total, row) => total + row.plannedCents, 0)
  return {
    baseCents,
    rows,
    unallocated,
    totalPlannedCents,
    economicBalanceCents: baseCents - totalPlannedCents,
  }
}

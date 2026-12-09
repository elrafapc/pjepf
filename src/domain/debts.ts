// Debts paid outside the cards (T16, ADR-033). The balance always comes from the bank statement,
// typed once a month; nothing here computes interest or an amortization schedule. Pure: everything
// comes from the arguments.

import { addMonths, compareMonths, monthsBetween, type Month } from './month.ts'

export type DebtBalance = { month: Month; balanceCents: number }

/** How many of the latest balance updates the pace looks at. */
export const PACE_WINDOW = 6

/** Oldest first; one per month (the table is unique per debt and month). Also the points of the evolution chart. */
export function sortedBalances(balances: readonly DebtBalance[]): DebtBalance[] {
  return [...balances].sort((a, b) => compareMonths(a.month, b.month))
}

/** The latest balance update, or null when the debt has none. */
export function latestBalance(balances: readonly DebtBalance[]): DebtBalance | null {
  return sortedBalances(balances).at(-1) ?? null
}

/** What is owed now: the latest update, else the original amount (nothing was paid yet as far as we know). */
export function outstandingCents(originalCents: number, balances: readonly DebtBalance[]): number {
  return latestBalance(balances)?.balanceCents ?? originalCents
}

/**
 * Share of the original amount already paid, in basis points rounded half up to one decimal
 * (multiples of 10, like the budget's percentages). Between 0 and 10000: a balance above the
 * original amount (interest) counts as 0% and a zero original amount as 0%.
 */
export function percentPaid(originalCents: number, outstanding: number): number {
  if (originalCents <= 0) return 0
  const paid = Math.min(Math.max(originalCents - outstanding, 0), originalCents)
  return Math.round((paid * 1000) / originalCents) * 10
}

/** A debt with nothing left to pay, as the bank says it. */
export function isPaidOff(originalCents: number, balances: readonly DebtBalance[]): boolean {
  return latestBalance(balances) !== null && outstandingCents(originalCents, balances) === 0
}

export type DebtPace = {
  /** Average reduction per month over the window, rounded half up to the cent. */
  monthlyReductionCents: number
  /** Months until the balance reaches zero at that pace, rounded up. */
  monthsLeft: number
  /** The month the debt is paid off at that pace, counted from the latest update. */
  payoffMonth: Month
}

/**
 * Pace of the last PACE_WINDOW updates: (oldest balance − latest balance) ÷ months between them,
 * so a skipped month does not count as a month without payment. Null when there are fewer than two
 * updates, when the balance did not fall, or when nothing is left to pay.
 */
export function debtPace(balances: readonly DebtBalance[]): DebtPace | null {
  const window = sortedBalances(balances).slice(-PACE_WINDOW)
  const first = window[0]
  const last = window.at(-1)
  if (!first || !last || window.length < 2) return null
  const reduction = first.balanceCents - last.balanceCents
  if (reduction <= 0 || last.balanceCents <= 0) return null
  const months = monthsBetween(first.month, last.month)
  const monthlyReductionCents = Math.round(reduction / months)
  if (monthlyReductionCents <= 0) return null
  const monthsLeft = Math.ceil(last.balanceCents / monthlyReductionCents)
  return { monthlyReductionCents, monthsLeft, payoffMonth: addMonths(last.month, monthsLeft) }
}

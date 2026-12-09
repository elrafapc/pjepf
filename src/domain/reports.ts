// Spending by category (Início "Para onde foi o dinheiro", ADR-039). Pure.
//
//   daily  = daily expenses out of checking (debit/Pix, ADR-020), in their competence month
//   cards  = card purchases, each installment in the month its statement is due (ADR-008)
//   all    = both
//
// Only categorized expenses count (spending.ts), so fixed bills, statement payments, transfers,
// adjustments and pre-loaded statements never do.

import { isDailySpending, type DailyTransaction } from './daily.ts'
import type { Month } from './month.ts'
import { spendingByCategory } from './spending.ts'

export type SpendingMode = 'daily' | 'cards' | 'all'

/** Categories shown by name; the rest are added up together. */
export const TOP_CATEGORIES = 6

export type CategorySlice = {
  /** null = the bucket of every category past the top ones. */
  categoryId: string | null
  cents: number
}

type MonthSpendingInput = {
  month: Month
  /** null when the household has no checking account. */
  checkingId: string | null
  /** Transactions dated in the month. */
  monthTransactions: readonly DailyTransaction[]
  /** Transactions on the card statements due in the month. */
  statementTransactions: readonly (DailyTransaction & { invoiceMonth: Month | null })[]
}

/** The month's spending per category, biggest first, with everything past the top ones in one bucket. */
export function categorySpending(mode: SpendingMode, input: MonthSpendingInput): CategorySlice[] {
  const { month, checkingId } = input
  const daily =
    mode === 'cards' || checkingId === null
      ? []
      : input.monthTransactions.filter((t) => t.competenceMonth === month && isDailySpending(t, checkingId))
  const cards = mode === 'daily' ? [] : input.statementTransactions.filter((t) => t.invoiceMonth === month)

  const sorted = [...spendingByCategory([...daily, ...cards])]
    .map(([categoryId, cents]) => ({ categoryId, cents }))
    .filter((slice) => slice.cents > 0)
    .sort((a, b) => b.cents - a.cents || a.categoryId.localeCompare(b.categoryId))
  const top: CategorySlice[] = sorted.slice(0, TOP_CATEGORIES)
  const rest = sorted.slice(TOP_CATEGORIES).reduce((total, slice) => total + slice.cents, 0)
  return rest > 0 ? [...top, { categoryId: null, cents: rest }] : top
}

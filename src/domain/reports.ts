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

export type CategoryAmount = { categoryId: string; cents: number }

export type CategorySlice =
  | CategoryAmount
  /** The bucket of every category past the top ones, with what it adds up, biggest first. */
  | { categoryId: null; cents: number; grouped: CategoryAmount[] }

/** The ids of the categories named "Outros": the user's own catch-all is never put inside ours. */
export function neverGroupedIds(categories: readonly { id: string; name: string }[]): Set<string> {
  return new Set(categories.filter((c) => c.name.trim().toLocaleLowerCase('pt-BR') === 'outros').map((c) => c.id))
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

/**
 * The month's spending per category, biggest first, with everything past the top ones in one bucket.
 * A category in `neverGrouped` is always named, taking one of the top places.
 */
export function categorySpending(
  mode: SpendingMode,
  input: MonthSpendingInput,
  neverGrouped: ReadonlySet<string> = new Set(),
): CategorySlice[] {
  const { month, checkingId } = input
  const daily =
    mode === 'cards' || checkingId === null
      ? []
      : input.monthTransactions.filter((t) => t.competenceMonth === month && isDailySpending(t, checkingId))
  const cards = mode === 'daily' ? [] : input.statementTransactions.filter((t) => t.invoiceMonth === month)

  return rankCategories(spendingByCategory([...daily, ...cards]), neverGrouped)
}

/**
 * Totals per category, biggest first, with everything past the top ones in one bucket. Shared by
 * the month (Início) and the year (Relatórios → Ano), so both group the same way.
 */
export function rankCategories(totals: ReadonlyMap<string, number>, neverGrouped: ReadonlySet<string> = new Set()): CategorySlice[] {
  const sorted = [...totals]
    .map(([categoryId, cents]) => ({ categoryId, cents }))
    .filter((slice) => slice.cents > 0)
    .sort((a, b) => b.cents - a.cents || a.categoryId.localeCompare(b.categoryId))
  const kept = sorted.filter((slice) => neverGrouped.has(slice.categoryId)).length
  const grouped = sorted.filter((slice) => !neverGrouped.has(slice.categoryId)).slice(Math.max(TOP_CATEGORIES - kept, 0))
  const named: CategorySlice[] = sorted.filter((slice) => !grouped.includes(slice))
  const rest = grouped.reduce((total, slice) => total + slice.cents, 0)
  return rest > 0 ? [...named, { categoryId: null, cents: rest, grouped }] : named
}

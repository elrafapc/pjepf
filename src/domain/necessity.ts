// Onde economizar (T19, ADR-059): the month's spending by necessity and by category. Pure.
//
// "Spending" is exactly the definition of Relatórios → Ano (ADR-058): a categorized expense that is
// a daily expense out of checking (by competence month) or a card purchase (by the month its
// statement is due). Transfers, statement payments, adjustments, pre-loaded statements, box yields
// and business costs never count, so the totals here add up to what the year report shows.

import { shareOf } from './budget.ts'
import { isDailySpending, type DailyTransaction } from './daily.ts'
import { roundHalfUp } from './money.ts'
import { compareMonths, type Month } from './month.ts'
import { isCategorySpending } from './spending.ts'

export type Necessity = 'essential' | 'superfluous' | 'unclassified'

export const NECESSITIES: readonly Necessity[] = ['essential', 'superfluous', 'unclassified']

export function isNecessity(value: unknown): value is Necessity {
  return (NECESSITIES as readonly unknown[]).includes(value)
}

/** How many closed months the category average looks at. */
export const AVERAGE_MONTHS = 3

export type NecessityTransaction = DailyTransaction & {
  /** Card only: the statement (by due month) it belongs to. */
  invoiceMonth: Month | null
}

export type NecessityCategory = { id: string; name: string; necessity: Necessity }

/** Transactions that are spending in `month`: the Ano definition, one month at a time. */
export function spendingInMonth<T extends NecessityTransaction>(
  transactions: readonly T[],
  month: Month,
  checkingId: string | null,
  cardIds: readonly string[],
): T[] {
  return transactions.filter(
    (t) =>
      isCategorySpending(t) &&
      ((checkingId !== null && compareMonths(t.competenceMonth, month) === 0 && isDailySpending(t, checkingId)) ||
        (t.invoiceMonth !== null && compareMonths(t.invoiceMonth, month) === 0 && cardIds.includes(t.accountId))),
  )
}

/** Positive cents per category for one month. */
export function monthTotals(
  transactions: readonly NecessityTransaction[],
  month: Month,
  checkingId: string | null,
  cardIds: readonly string[],
): Map<string, number> {
  const totals = new Map<string, number>()
  for (const t of spendingInMonth(transactions, month, checkingId, cardIds)) {
    if (t.categoryId === null) continue
    totals.set(t.categoryId, (totals.get(t.categoryId) ?? 0) - t.amountCents)
  }
  return totals
}

/** The closed months the average uses: the latest ones strictly before `month`. */
export function averageMonths(closedMonths: readonly Month[], month: Month): Month[] {
  return [...new Set(closedMonths)]
    .filter((closed) => compareMonths(closed, month) < 0)
    .sort((a, b) => compareMonths(b, a))
    .slice(0, AVERAGE_MONTHS)
}

export type NecessitySlice = { cents: number; share: number | null }

export type SuperfluousRow = {
  categoryId: string
  name: string
  cents: number
  /** Average of the closed months, a month with no spending counting as zero; null = none closed. */
  averageCents: number | null
  /** Month − average; null without an average. */
  variationCents: number | null
}

export type SavingsReport = {
  month: Month
  totalCents: number
  essential: NecessitySlice
  superfluous: NecessitySlice
  unclassified: NecessitySlice
  /** Superfluous categories with spending this month, biggest first. */
  superfluousCategories: SuperfluousRow[]
  /** Categories with spending this month and no classification. */
  unclassifiedCount: number
  /** True when the household classified at least one category (spending or not). */
  anyClassified: boolean
  /** The closed months behind the averages. */
  averagedMonths: Month[]
}

type ReportInput = {
  month: Month
  checkingId: string | null
  cardIds: readonly string[]
  categories: readonly NecessityCategory[]
  /** Every month flagged closed (any month; the latest ones before `month` are used). */
  closedMonths: readonly Month[]
  /** Transactions of `month` and of the months behind the averages. */
  transactions: readonly NecessityTransaction[]
}

export function buildSavingsReport(input: ReportInput): SavingsReport {
  const { month, checkingId, cardIds, categories, transactions } = input
  const necessityOf = new Map(categories.map((c) => [c.id, c.necessity] as const))
  const nameOf = new Map(categories.map((c) => [c.id, c.name] as const))
  const totals = monthTotals(transactions, month, checkingId, cardIds)
  const averaged = averageMonths(input.closedMonths, month)
  const past = averaged.map((m) => monthTotals(transactions, m, checkingId, cardIds))

  const sums: Record<Necessity, number> = { essential: 0, superfluous: 0, unclassified: 0 }
  let totalCents = 0
  let unclassifiedCount = 0
  const superfluousCategories: SuperfluousRow[] = []
  for (const [categoryId, cents] of totals) {
    if (cents <= 0) continue
    // A category that no longer exists counts as unclassified.
    const necessity = necessityOf.get(categoryId) ?? 'unclassified'
    sums[necessity] += cents
    totalCents += cents
    if (necessity === 'unclassified') unclassifiedCount += 1
    if (necessity === 'superfluous') {
      const averageCents =
        past.length === 0 ? null : roundHalfUp(past.reduce((sum, m) => sum + (m.get(categoryId) ?? 0), 0) / past.length)
      superfluousCategories.push({
        categoryId,
        name: nameOf.get(categoryId) ?? '',
        cents,
        averageCents,
        variationCents: averageCents === null ? null : cents - averageCents,
      })
    }
  }
  superfluousCategories.sort((a, b) => b.cents - a.cents || a.categoryId.localeCompare(b.categoryId))

  const slice = (cents: number): NecessitySlice => ({ cents, share: totalCents > 0 ? shareOf(cents, totalCents) : null })
  return {
    month,
    totalCents,
    essential: slice(sums.essential),
    superfluous: slice(sums.superfluous),
    unclassified: slice(sums.unclassified),
    superfluousCategories,
    unclassifiedCount,
    anyClassified: categories.some((c) => c.necessity !== 'unclassified'),
    averagedMonths: averaged,
  }
}

/** The month's spending in one category, newest first (for "tap a category to see them"). */
export function categoryTransactions<T extends NecessityTransaction & { date: string }>(
  transactions: readonly T[],
  month: Month,
  categoryId: string,
  checkingId: string | null,
  cardIds: readonly string[],
): T[] {
  return spendingInMonth(transactions, month, checkingId, cardIds)
    .filter((t) => t.categoryId === categoryId)
    .sort((a, b) => b.date.localeCompare(a.date))
}

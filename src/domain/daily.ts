// Daily spending ("dia a dia") and its envelope (ADR-010, ADR-020). Pure: everything comes
// from the arguments.
//
//   daily spending      = expenses out of checking with a category and no month-plan entry
//                         (quick "+ Gasto" entries); plan items (T10) carry a month entry,
//                         card purchases (T12) live on the card account
//   envelope            = the month's override, else the household's envelope
//   envelope remaining  = envelope − the month's daily spending (negative = over the envelope)

import { compareMonths, type Month } from './month.ts'

export type DailyTransaction = {
  accountId: string
  type: string
  categoryId: string | null
  monthEntryId: string | null
  competenceMonth: Month
  /** Signed cents (expenses are negative). */
  amountCents: number
}

export function isDailySpending(transaction: DailyTransaction, checkingAccountId: string): boolean {
  return (
    transaction.accountId === checkingAccountId &&
    transaction.type === 'expense' &&
    transaction.categoryId !== null &&
    transaction.monthEntryId === null
  )
}

/** Positive cents spent day to day in the month (by competence month). */
export function dailySpending(
  transactions: readonly DailyTransaction[],
  month: Month,
  checkingAccountId: string,
): number {
  return transactions.reduce(
    (total, transaction) =>
      isDailySpending(transaction, checkingAccountId) && compareMonths(transaction.competenceMonth, month) === 0
        ? total - transaction.amountCents
        : total,
    0,
  )
}

/** The month's envelope: its own override when set, else the household's. */
export function monthEnvelope(householdEnvelopeCents: number, monthOverrideCents: number | null = null): number {
  return monthOverrideCents ?? householdEnvelopeCents
}

/** Envelope − spent; negative when the month went over the envelope. */
export function envelopeRemaining(envelopeCents: number, spentCents: number): number {
  return envelopeCents - spentCents
}

/**
 * Most used first (count descending); ties keep the given order (the household's category
 * order), so categories never used stay in their default order.
 */
export function sortByUsage<T extends { id: string }>(categories: readonly T[], usage: ReadonlyMap<string, number>): T[] {
  return categories
    .map((category, index) => ({ category, index, count: usage.get(category.id) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .map((entry) => entry.category)
}

/** Usage count per category from the category ids of past expenses (nulls ignored). */
export function countUsage(categoryIds: readonly (string | null)[]): Map<string, number> {
  const usage = new Map<string, number>()
  for (const id of categoryIds) if (id !== null) usage.set(id, (usage.get(id) ?? 0) + 1)
  return usage
}

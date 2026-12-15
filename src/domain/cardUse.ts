// A card that is out of use (T20b, ADR-061): where it still shows, and when it can't be turned
// off. No money rule lives here: statements are summed by statementSummary.

import { statementSummary, type CardTransaction } from './installments.ts'
import { compareMonths, type Month } from './month.ts'

export type UsableCard = { id: string; inUse?: boolean }

/**
 * Whether the statement due in the month has anything on it: purchase, installment, pre-loaded
 * amount, adjustment or payment. The statement every screen shows for that month (ADR-045).
 */
export function hasValueInMonth(transactions: readonly CardTransaction[], month: Month): boolean {
  return statementSummary(transactions, month).recorded
}

/** A card in use always shows; one out of use only in a month with something on it. */
export function cardShownInMonth(card: UsableCard, transactions: readonly CardTransaction[], month: Month): boolean {
  return card.inUse !== false || hasValueInMonth(transactions, month)
}

export type PendingStatement = { month: Month; remainingCents: number }

/**
 * What keeps a card from being turned off: every statement with something left to pay, which
 * covers overdue ones and installments still to come. Oldest first.
 */
export function pendingStatements(transactions: readonly CardTransaction[]): PendingStatement[] {
  const months = new Set<Month>()
  for (const transaction of transactions) if (transaction.invoiceMonth !== null) months.add(transaction.invoiceMonth)
  return [...months]
    .sort(compareMonths)
    .map((month) => ({ month, remainingCents: statementSummary(transactions, month).remainingCents }))
    .filter((pending) => pending.remainingCents > 0)
}

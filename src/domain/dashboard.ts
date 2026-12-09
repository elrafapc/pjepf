// What the blocks of Início draw (ADR-038). Pure: everything comes from the arguments.

import { openInvoiceMonth, statementDates, statementSummary, type CardDays, type CardTransaction } from './installments.ts'
import { addMonths, compareMonths, monthOf, type Month } from './month.ts'

export function daysInMonth(month: Month): number {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
}

/** The date of a day in a month ('YYYY-MM-DD'); a day past the end means the last day. */
export function dateOfDay(month: Month, day: number): string {
  return `${month.slice(0, 8)}${String(Math.min(day, daysInMonth(month))).padStart(2, '0')}`
}

/**
 * The checking balance at the end of each day of the month: up to today in the current month, the
 * whole month when it is past, nothing when it is still ahead.
 *
 * `sinceMonthStart` = every transaction of the account dated on or after the month's first day,
 * so that the balance before the month is the balance now minus their sum.
 */
export function runningBalance(
  balanceNowCents: number,
  sinceMonthStart: readonly { date: string; amountCents: number }[],
  month: Month,
  today: string,
): number[] {
  const current = monthOf(today)
  if (compareMonths(month, current) > 0) return []
  const days = compareMonths(month, current) === 0 ? Number(today.slice(8, 10)) : daysInMonth(month)
  let balance = sinceMonthStart.reduce((total, t) => total - t.amountCents, balanceNowCents)
  return Array.from({ length: days }, (_, index) => {
    const date = dateOfDay(month, index + 1)
    for (const t of sinceMonthStart) if (t.date === date) balance += t.amountCents
    return balance
  })
}

export type DueStatus =
  | { kind: 'none' }
  | { kind: 'late' }
  | { kind: 'today' }
  | { kind: 'upcoming'; days: number }

/** Where a bill stands today; `dueDate` null = it has no due day. */
export function dueStatus(dueDate: string | null, today: string): DueStatus {
  if (dueDate === null) return { kind: 'none' }
  const days = Math.round((Date.parse(dueDate) - Date.parse(today)) / 86_400_000)
  if (days < 0) return { kind: 'late' }
  if (days === 0) return { kind: 'today' }
  return { kind: 'upcoming', days }
}

/** Statements shown per card, the current one included. */
export const OUTLOOK_MONTHS = 6

export type CardOutlook = {
  invoiceMonth: Month
  dueDate: string
  totalCents: number
  status: 'open' | 'closed' | 'paid'
  /** The current statement and the 5 after it. */
  next: { month: Month; totalCents: number }[]
  /** What is left to pay on those statements. */
  committedCents: number
}

/**
 * A card on Início: the statement taking purchases today (the one Contas calls current), or, when
 * the selected month is past or ahead, the one open on its last or first day.
 */
export function cardOutlook(
  card: CardDays,
  transactions: readonly CardTransaction[],
  month: Month,
  today: string,
): CardOutlook {
  const side = compareMonths(month, monthOf(today))
  const reference = side === 0 ? today : side < 0 ? dateOfDay(month, daysInMonth(month)) : month
  const invoiceMonth = openInvoiceMonth(reference, card)
  const summaries = Array.from({ length: OUTLOOK_MONTHS }, (_, i) =>
    statementSummary(transactions, addMonths(invoiceMonth, i)),
  )
  const current = summaries[0]!
  const { closingDate, dueDate } = statementDates(invoiceMonth, card)
  return {
    invoiceMonth,
    dueDate,
    totalCents: current.totalCents,
    status: current.status === 'paid' ? 'paid' : today >= closingDate ? 'closed' : 'open',
    next: summaries.map((s) => ({ month: s.invoiceMonth, totalCents: Math.max(s.totalCents, 0) })),
    committedCents: summaries.reduce((total, s) => total + s.remainingCents, 0),
  }
}

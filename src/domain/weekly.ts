// Weekly pace of the Dia a dia envelope (ADR-029, ADR-047). Pure: everything comes from the
// arguments.
//
//   week          = Monday to Sunday, clipped to the month
//   weekly limit  = envelope × days of the week inside the month ÷ days in the month, half up;
//                   the last week takes the rounding remainder, so the limits add up to the envelope
//   week spending = daily spending (debit/Pix, ADR-020) dated in the week; never card purchases
//
// No rollover: what one week leaves or overspends does not change another's limit.

import { isDailySpending, type DailyTransaction } from './daily.ts'
import { dateOfDay, daysInMonth } from './dashboard.ts'
import type { Month } from './month.ts'

export type Week = {
  /** First and last day of the week inside the month ('YYYY-MM-DD'). */
  start: string
  end: string
  limitCents: number
  spentCents: number
  /** How much the spending passes the limit; 0 = on pace. */
  overCents: number
}

/** First and last day of the month of each Monday–Sunday week touching it. */
function weekDays(month: Month): { first: number; last: number }[] {
  const total = daysInMonth(month)
  // 0 = Monday.
  const offset = (new Date(`${month}T00:00:00Z`).getUTCDay() + 6) % 7
  const weeks: { first: number; last: number }[] = []
  for (let first = 1; first <= total; ) {
    const last = Math.min(first + 6 - ((first - 1 + offset) % 7), total)
    weeks.push({ first, last })
    first = last + 1
  }
  return weeks
}

/** Every week of the month with its limit and what was spent in it. */
export function weeklyPace(
  envelopeCents: number,
  transactions: readonly (DailyTransaction & { date: string })[],
  month: Month,
  checkingAccountId: string,
): Week[] {
  const total = daysInMonth(month)
  const daily = transactions.filter((t) => isDailySpending(t, checkingAccountId))
  const weeks = weekDays(month)
  let allotted = 0
  return weeks.map(({ first, last }, index) => {
    const limitCents =
      index === weeks.length - 1
        ? envelopeCents - allotted
        : Math.floor((2 * envelopeCents * (last - first + 1) + total) / (2 * total))
    allotted += limitCents
    const start = dateOfDay(month, first)
    const end = dateOfDay(month, last)
    const spentCents = daily.reduce((sum, t) => (t.date >= start && t.date <= end ? sum - t.amountCents : sum), 0)
    return { start, end, limitCents, spentCents, overCents: Math.max(spentCents - limitCents, 0) }
  })
}

/** The week holding the date; undefined when the date is in another month. */
export function weekOf(weeks: readonly Week[], date: string): Week | undefined {
  return weeks.find((week) => date >= week.start && date <= week.end)
}

// The weekly balance reminder of the savings boxes (P-9, ADR-056). Pure: a box is due when no
// balance update or yield was logged in it in the last 7 days, today included, unless it "não rende".

import { addDays } from './notices.ts'

export const YIELD_INTERVAL_DAYS = 7

/** The first day of the window, 'YYYY-MM-DD': a yield dated on it or later is recent enough. */
export function yieldWindowStart(today: string): string {
  return addDays(today, 1 - YIELD_INTERVAL_DAYS)
}

type Yield = { accountId: string; date: string }

/** The latest yield date of each account ('YYYY-MM-DD'): when its balance was last checked. */
export function lastYieldDates(yields: readonly Yield[]): Map<string, string> {
  const dates = new Map<string, string>()
  for (const { accountId, date } of yields) {
    if (date > (dates.get(accountId) ?? '')) dates.set(accountId, date)
  }
  return dates
}

/** The boxes due, the stalest first; one never checked counts from the day it was opened. */
export function boxesDueForYield<Box extends { id: string; type: string; noYield?: boolean; openingDate?: string }>(
  boxes: readonly Box[],
  yields: readonly Yield[],
  today: string,
): Box[] {
  const since = yieldWindowStart(today)
  const last = lastYieldDates(yields)
  const staleSince = (box: Box) => last.get(box.id) ?? box.openingDate ?? ''
  return boxes
    .filter((box) => box.type === 'savings' && !box.noYield && (last.get(box.id) ?? '') < since)
    .sort((a, b) => staleSince(a).localeCompare(staleSince(b)))
}

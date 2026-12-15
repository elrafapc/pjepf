// The "Pendências" panel (P-7, ADR-053): "Lembrar em 1 semana". Pure. A snooze is one more string
// in the user's dismissals, "snooze:<notice id>@<first day it shows again>", plus "#<count>" for a
// notice that counts things: more of them than when it was snoozed brings it back early.

export const SNOOZE_DAYS = 7

const prefix = (noticeId: string) => `snooze:${noticeId}@`

/** `day` ('YYYY-MM-DD') plus a number of calendar days. */
export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year!, month! - 1, date! + days)).toISOString().slice(0, 10)
}

/** The dismissals with the notice snoozed for a week from `today`; an earlier snooze of it is dropped. */
export function withSnooze(ids: readonly string[], noticeId: string, today: string, count?: number): string[] {
  const until = addDays(today, SNOOZE_DAYS)
  return [
    ...ids.filter((id) => !id.startsWith(prefix(noticeId))),
    `${prefix(noticeId)}${until}${count === undefined ? '' : `#${count}`}`,
  ]
}

/** Snoozed until the day comes or, for a notice with a `count`, until it passes the count at the snooze. */
export function isSnoozed(ids: readonly string[], noticeId: string, today: string, count?: number): boolean {
  return ids.some((id) => {
    if (!id.startsWith(prefix(noticeId))) return false
    const [until = '', snoozedCount] = id.slice(prefix(noticeId).length).split('#')
    if (today >= until) return false
    return count === undefined || snoozedCount === undefined || count <= Number(snoozedCount)
  })
}

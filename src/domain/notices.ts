// The "Pendências" panel (P-7, ADR-053): "Lembrar em 1 semana". Pure. A snooze is one more string
// in the user's dismissals, "snooze:<notice id>@<first day it shows again>".

export const SNOOZE_DAYS = 7

const prefix = (noticeId: string) => `snooze:${noticeId}@`

/** `day` ('YYYY-MM-DD') plus a number of calendar days. */
export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year!, month! - 1, date! + days)).toISOString().slice(0, 10)
}

/** The dismissals with the notice snoozed for a week from `today`; an earlier snooze of it is dropped. */
export function withSnooze(ids: readonly string[], noticeId: string, today: string): string[] {
  return [...ids.filter((id) => !id.startsWith(prefix(noticeId))), `${prefix(noticeId)}${addDays(today, SNOOZE_DAYS)}`]
}

export function isSnoozed(ids: readonly string[], noticeId: string, today: string): boolean {
  return ids.some((id) => id.startsWith(prefix(noticeId)) && today < id.slice(prefix(noticeId).length))
}

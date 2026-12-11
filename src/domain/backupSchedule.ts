// When the weekly backup reminder is due (ADR-034, ADR-053). Pure: the clock and the width come in as arguments.

/** The weekly reminder is desktop only. */
export const DESKTOP_MIN_WIDTH = 1024

export function isDesktopWidth(width: number): boolean {
  return width >= DESKTOP_MIN_WIDTH
}

/** ISO 8601 week of a local date, e.g. "2026-W50" (weeks start on Monday; week 1 holds the first Thursday). */
export function isoWeekKey(date: Date): string {
  const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const weekday = day.getUTCDay() || 7
  day.setUTCDate(day.getUTCDate() + 4 - weekday) // the Thursday of this week decides the year
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1)
  const week = Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7)
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

/** True when no backup (Drive or download) was made in the current ISO week. */
export function backupPendingThisWeek(lastBackupAt: string | null, now: Date): boolean {
  if (!lastBackupAt) return true
  const last = new Date(lastBackupAt)
  if (Number.isNaN(last.getTime())) return true
  return isoWeekKey(last) !== isoWeekKey(now)
}

/** A household this new has no reminder yet. */
export const FIRST_REMINDER_AFTER_DAYS = 7

export type ReminderInput = {
  width: number
  householdCreatedAt: string
  lastBackupAt: string | null
  now: Date
}

/** Desktop, a household at least a week old, and no backup in the current ISO week. */
export function backupReminderDue({ width, householdCreatedAt, lastBackupAt, now }: ReminderInput): boolean {
  const age = now.getTime() - new Date(householdCreatedAt).getTime()
  return isDesktopWidth(width) && age >= FIRST_REMINDER_AFTER_DAYS * 86_400_000 && backupPendingThisWeek(lastBackupAt, now)
}

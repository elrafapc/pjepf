// When the weekly backup prompt shows (T24a follow-up). Pure: the clock and the width come in as arguments.

/** The weekly prompt and banner are desktop only. */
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

export type PromptInput = {
  width: number
  lastBackupAt: string | null
  now: Date
  /** "Agora não" was chosen in this session. */
  dismissed: boolean
}

export type PromptState = {
  /** Full-screen "Backup semanal" on open. */
  showPrompt: boolean
  /** Brass banner on Início after "Agora não". */
  showBanner: boolean
}

export function promptState({ width, lastBackupAt, now, dismissed }: PromptInput): PromptState {
  const due = isDesktopWidth(width) && backupPendingThisWeek(lastBackupAt, now)
  return { showPrompt: due && !dismissed, showBanner: due && dismissed }
}

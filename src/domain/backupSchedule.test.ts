import { describe, expect, it } from 'vitest'
import { backupPendingThisWeek, isDesktopWidth, isoWeekKey, promptState } from './backupSchedule.ts'

describe('isDesktopWidth', () => {
  it('is false at 1023 and true at 1024', () => {
    expect(isDesktopWidth(1023)).toBe(false)
    expect(isDesktopWidth(1024)).toBe(true)
  })
})

describe('isoWeekKey', () => {
  it('starts weeks on Monday', () => {
    expect(isoWeekKey(new Date(2026, 11, 6))).toBe('2026-W49') // Sunday
    expect(isoWeekKey(new Date(2026, 11, 7))).toBe('2026-W50') // Monday
    expect(isoWeekKey(new Date(2026, 11, 13))).toBe('2026-W50') // Sunday
  })

  it('uses the ISO year around New Year', () => {
    expect(isoWeekKey(new Date(2026, 11, 31))).toBe('2026-W53')
    expect(isoWeekKey(new Date(2027, 0, 3))).toBe('2026-W53')
    expect(isoWeekKey(new Date(2027, 0, 4))).toBe('2027-W01')
    expect(isoWeekKey(new Date(2024, 11, 30))).toBe('2025-W01')
  })
})

describe('backupPendingThisWeek', () => {
  const now = new Date(2026, 11, 9, 10, 0) // Wednesday, week 50

  it('is pending without a backup', () => {
    expect(backupPendingThisWeek(null, now)).toBe(true)
    expect(backupPendingThisWeek('not a date', now)).toBe(true)
  })

  it('is pending when the last backup was in an earlier week, even one day before', () => {
    expect(backupPendingThisWeek(new Date(2026, 11, 6, 23, 0).toISOString(), now)).toBe(true)
  })

  it('is done when the last backup was this week', () => {
    expect(backupPendingThisWeek(new Date(2026, 11, 7, 0, 5).toISOString(), now)).toBe(false)
    expect(backupPendingThisWeek(new Date(2026, 11, 9, 9, 0).toISOString(), now)).toBe(false)
  })
})

describe('promptState', () => {
  const now = new Date(2026, 11, 9, 10, 0)
  const stale = new Date(2026, 11, 1).toISOString()
  const fresh = new Date(2026, 11, 8).toISOString()

  it('shows the full-screen prompt on desktop when the week has no backup', () => {
    expect(promptState({ width: 1024, lastBackupAt: stale, now, dismissed: false })).toEqual({ showPrompt: true, showBanner: false })
    expect(promptState({ width: 1440, lastBackupAt: null, now, dismissed: false })).toEqual({ showPrompt: true, showBanner: false })
  })

  it('shows neither below 1024px', () => {
    expect(promptState({ width: 1023, lastBackupAt: stale, now, dismissed: false })).toEqual({ showPrompt: false, showBanner: false })
    expect(promptState({ width: 375, lastBackupAt: null, now, dismissed: true })).toEqual({ showPrompt: false, showBanner: false })
  })

  it('shows the banner instead after "Agora não"', () => {
    expect(promptState({ width: 1200, lastBackupAt: stale, now, dismissed: true })).toEqual({ showPrompt: false, showBanner: true })
  })

  it('shows nothing once the week has a backup', () => {
    expect(promptState({ width: 1200, lastBackupAt: fresh, now, dismissed: false })).toEqual({ showPrompt: false, showBanner: false })
    expect(promptState({ width: 1200, lastBackupAt: fresh, now, dismissed: true })).toEqual({ showPrompt: false, showBanner: false })
  })
})

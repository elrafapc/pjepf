import { describe, expect, it } from 'vitest'
import { backupPendingThisWeek, backupReminderDue, isDesktopWidth, isoWeekKey } from './backupSchedule.ts'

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

describe('backupReminderDue', () => {
  const now = new Date(2026, 11, 9, 10, 0) // Wednesday
  const old = new Date(2026, 9, 1).toISOString()
  const stale = new Date(2026, 11, 1).toISOString()
  const fresh = new Date(2026, 11, 8).toISOString()
  const due = (over: Partial<Parameters<typeof backupReminderDue>[0]>) =>
    backupReminderDue({ width: 1024, householdCreatedAt: old, lastBackupAt: stale, now, ...over })

  it('is due on a computer when the week has no backup', () => {
    expect(due({})).toBe(true)
    expect(due({ lastBackupAt: null })).toBe(true)
  })

  it('is never due below 1024px', () => {
    expect(due({ width: 1023 })).toBe(false)
  })

  it('is cleared by a backup in this ISO week', () => {
    expect(due({ lastBackupAt: fresh })).toBe(false)
  })

  it('waits until the household is 7 days old', () => {
    expect(due({ householdCreatedAt: new Date(2026, 11, 2, 10, 1).toISOString(), lastBackupAt: null })).toBe(false)
    expect(due({ householdCreatedAt: new Date(2026, 11, 2, 10, 0).toISOString(), lastBackupAt: null })).toBe(true)
  })
})

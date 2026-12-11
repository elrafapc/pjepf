import { describe, expect, it } from 'vitest'
import { isSnoozed, withSnooze } from './notices.ts'

describe('snooze', () => {
  const ids = withSnooze(['hint:box'], 'backup', '2026-12-11')

  it('hides for 7 days and shows again on the 7th day after', () => {
    expect(isSnoozed(ids, 'backup', '2026-12-11')).toBe(true)
    expect(isSnoozed(ids, 'backup', '2026-12-17')).toBe(true)
    expect(isSnoozed(ids, 'backup', '2026-12-18')).toBe(false)
  })

  it('crosses months and years', () => {
    const late = withSnooze([], 'backup', '2026-12-28')
    expect(isSnoozed(late, 'backup', '2027-01-03')).toBe(true)
    expect(isSnoozed(late, 'backup', '2027-01-04')).toBe(false)
  })

  it('is per notice, even when one id starts with the other', () => {
    expect(isSnoozed(ids, 'back', '2026-12-11')).toBe(false)
    expect(isSnoozed(ids, 'first-step:box', '2026-12-11')).toBe(false)
  })

  it('replaces an earlier snooze and keeps everything else', () => {
    expect(withSnooze(ids, 'backup', '2026-12-20')).toEqual(['hint:box', 'snooze:backup@2026-12-27'])
  })
})

import { describe, expect, it } from 'vitest'
import {
  accessState,
  daysLabel,
  DEFAULT_PERIOD,
  extendedExpiry,
  isExpired,
  isValidPeriod,
  localDay,
  periodArgs,
} from './access.ts'

const now = new Date('2026-12-11T12:00:00Z')

describe('accessState', () => {
  it('null never expires', () => {
    expect(accessState(null, now)).toEqual({ kind: 'unlimited' })
    expect(isExpired(null, new Date('2100-01-01T00:00:00Z'))).toBe(false)
  })

  it('is active with more than 7 days left', () => {
    expect(accessState('2027-02-09T12:00:00Z', now)).toEqual({ kind: 'active', daysLeft: 60 })
    expect(accessState('2026-12-19T12:00:00Z', now)).toEqual({ kind: 'active', daysLeft: 8 })
  })

  it('is expiring in the last 7 days, rounding partial days up', () => {
    expect(accessState('2026-12-18T12:00:00Z', now)).toEqual({ kind: 'expiring', daysLeft: 7 })
    expect(accessState('2026-12-11T12:00:01Z', now)).toEqual({ kind: 'expiring', daysLeft: 1 })
    expect(accessState('2026-12-12T18:00:00Z', now)).toEqual({ kind: 'expiring', daysLeft: 2 })
  })

  it('is expired at and after the moment it ends', () => {
    expect(accessState('2026-12-11T12:00:00Z', now)).toEqual({ kind: 'expired' })
    expect(isExpired('2026-11-01T00:00:00Z', now)).toBe(true)
  })
})

describe('daysLabel', () => {
  it('uses the singular for one day', () => {
    expect(daysLabel(1)).toBe('1 dia')
    expect(daysLabel(5)).toBe('5 dias')
  })
})

describe('periods', () => {
  it('turns a period into RPC arguments, 60 days by default', () => {
    expect(periodArgs(DEFAULT_PERIOD)).toEqual({ p_access_days: 60, p_access_until: null })
    expect(periodArgs({ kind: 'until', date: '2027-03-31' })).toEqual({ p_access_days: null, p_access_until: '2027-03-31' })
    expect(periodArgs({ kind: 'none' })).toEqual({ p_access_days: null, p_access_until: null })
  })

  it('refuses a missing or past date and out-of-range days', () => {
    expect(isValidPeriod({ kind: 'until', date: '' }, '2026-12-11')).toBe(false)
    expect(isValidPeriod({ kind: 'until', date: '2026-12-10' }, '2026-12-11')).toBe(false)
    expect(isValidPeriod({ kind: 'until', date: '2026-12-11' }, '2026-12-11')).toBe(true)
    expect(isValidPeriod({ kind: 'days', days: 0 }, '2026-12-11')).toBe(false)
    expect(isValidPeriod({ kind: 'days', days: 365 }, '2026-12-11')).toBe(true)
    expect(isValidPeriod({ kind: 'none' }, '2026-12-11')).toBe(true)
  })
})

describe('extendedExpiry', () => {
  it('counts from now when the access already ended', () => {
    expect(extendedExpiry('2026-12-01T00:00:00Z', 30, now).toISOString()).toBe('2027-01-10T12:00:00.000Z')
  })

  it('counts from the current expiry when it is still ahead', () => {
    expect(extendedExpiry('2026-12-15T12:00:00Z', 30, now).toISOString()).toBe('2027-01-14T12:00:00.000Z')
  })

  it('counts from now without an expiry', () => {
    expect(extendedExpiry(null, 60, now).toISOString()).toBe('2027-02-09T12:00:00.000Z')
  })
})

describe('localDay', () => {
  it('is the local date, zero-padded', () => {
    expect(localDay(new Date(2027, 0, 5, 23, 30))).toBe('2027-01-05')
  })
})

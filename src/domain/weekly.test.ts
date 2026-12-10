import { describe, expect, it } from 'vitest'
import { weekOf, weeklyPace } from './weekly.ts'

// Fake values only.
const DEC = '2026-12-01'
const ENVELOPE = 600_000

function expense(date: string, cents: number, overrides: { accountId?: string; categoryId?: string | null; monthEntryId?: string | null; type?: string } = {}) {
  return {
    accountId: 'checking',
    type: 'expense',
    categoryId: 'food',
    monthEntryId: null,
    competenceMonth: `${date.slice(0, 7)}-01`,
    amountCents: -cents,
    date,
    ...overrides,
  }
}

const ranges = (month: string) =>
  weeklyPace(ENVELOPE, [], month, 'checking').map((w) => `${w.start.slice(8)}-${w.end.slice(8)}`)
const limits = (month: string, envelope = ENVELOPE) =>
  weeklyPace(envelope, [], month, 'checking').map((w) => w.limitCents)
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

describe('weeklyPace', () => {
  it('clips the Monday–Sunday weeks of dez/2026 to the month', () => {
    expect(ranges(DEC)).toEqual(['01-06', '07-13', '14-20', '21-27', '28-31'])
  })

  it('limits each week by its days, and the last one takes the rounding remainder', () => {
    expect(limits(DEC)).toEqual([116_129, 135_484, 135_484, 135_484, 77_419])
    expect(sum(limits(DEC))).toBe(ENVELOPE)
  })

  it('adds up to the envelope when rounding would leave a cent over or short', () => {
    for (const envelope of [100_001, 333_333, 599_999]) expect(sum(limits(DEC, envelope))).toBe(envelope)
  })

  it('splits a 28-day February that starts on a Sunday', () => {
    expect(ranges('2026-02-01')).toEqual(['01-01', '02-08', '09-15', '16-22', '23-28'])
    expect(limits('2026-02-01')).toEqual([21_429, 150_000, 150_000, 150_000, 128_571])
  })

  it('gives four equal weeks to a 28-day month starting on Monday', () => {
    expect(ranges('2027-02-01')).toEqual(['01-07', '08-14', '15-21', '22-28'])
    expect(limits('2027-02-01')).toEqual([150_000, 150_000, 150_000, 150_000])
  })

  it('starts with a full week when the month starts on Monday', () => {
    expect(ranges('2026-06-01')).toEqual(['01-07', '08-14', '15-21', '22-28', '29-30'])
    expect(limits('2026-06-01')).toEqual([140_000, 140_000, 140_000, 140_000, 40_000])
  })

  it('handles a month touching six weeks', () => {
    expect(ranges('2026-08-01')).toEqual(['01-02', '03-09', '10-16', '17-23', '24-30', '31-31'])
    expect(sum(limits('2026-08-01'))).toBe(ENVELOPE)
  })

  it('counts each expense in the week of its date, edges included', () => {
    const weeks = weeklyPace(ENVELOPE, [expense('2026-12-06', 1_000), expense('2026-12-07', 2_000), expense('2026-12-13', 3_000)], DEC, 'checking')
    expect(weeks.map((w) => w.spentCents)).toEqual([1_000, 5_000, 0, 0, 0])
  })

  it('never counts card purchases, plan payments or transfers', () => {
    const weeks = weeklyPace(
      ENVELOPE,
      [
        expense('2026-12-08', 90_000, { accountId: 'card' }),
        expense('2026-12-08', 80_000, { monthEntryId: 'entry' }),
        expense('2026-12-08', 70_000, { type: 'transfer', categoryId: null }),
        expense('2026-12-08', 500),
      ],
      DEC,
      'checking',
    )
    expect(weeks[1]!.spentCents).toBe(500)
  })

  it('says how much a week passes its limit, without changing the other weeks', () => {
    const weeks = weeklyPace(ENVELOPE, [expense('2026-12-02', 120_000), expense('2026-12-09', 135_484)], DEC, 'checking')
    expect(weeks.map((w) => w.overCents)).toEqual([3_871, 0, 0, 0, 0])
    // No rollover.
    expect(weeks.map((w) => w.limitCents)).toEqual(limits(DEC))
  })
})

describe('weekOf', () => {
  const weeks = weeklyPace(ENVELOPE, [], DEC, 'checking')

  it('finds the week holding a date', () => {
    expect(weekOf(weeks, '2026-12-10')?.start).toBe('2026-12-07')
  })

  it('finds none for a date in another month', () => {
    expect(weekOf(weeks, '2027-01-01')).toBeUndefined()
  })
})

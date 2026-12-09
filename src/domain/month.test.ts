import { addMonths, compareMonths, currentMonth, isBetween, isMonth, monthLabel, monthOf, monthsBetween } from './month.ts'

describe('isMonth', () => {
  it.each(['2026-12-01', '2024-01-01'])('accepts %j', (value) => {
    expect(isMonth(value)).toBe(true)
  })

  it.each(['2026-12-02', '2026-13-01', '2026-00-01', '2026-1-01', '26-12-01', ''])('rejects %j', (value) => {
    expect(isMonth(value)).toBe(false)
  })
})

describe('monthOf', () => {
  it('returns the first day of the date month', () => {
    expect(monthOf('2026-12-15')).toBe('2026-12-01')
    expect(monthOf('2026-01-01')).toBe('2026-01-01')
  })

  it.each(['2026-13-05', '2026/12/15', 'x'])('rejects %j', (value) => {
    expect(() => monthOf(value)).toThrow('Invalid date')
  })
})

describe('currentMonth', () => {
  it('uses the local year and month', () => {
    expect(currentMonth(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-01')
    expect(currentMonth(new Date(2027, 0, 1, 0, 0))).toBe('2027-01-01')
  })

  it('defaults to now', () => {
    expect(isMonth(currentMonth())).toBe(true)
  })
})

describe('addMonths', () => {
  it.each([
    ['2026-12-01', 1, '2027-01-01'],
    ['2026-12-01', 0, '2026-12-01'],
    ['2026-01-01', -1, '2025-12-01'],
    ['2026-03-01', 12, '2027-03-01'],
    ['2026-03-01', -27, '2023-12-01'],
    ['2026-06-01', 30, '2028-12-01'],
  ])('%s + %i → %s', (month, count, expected) => {
    expect(addMonths(month, count)).toBe(expected)
  })

  it('rejects an invalid month', () => {
    expect(() => addMonths('2026-12-15', 1)).toThrow('Invalid month')
  })

  it('rejects a fractional count', () => {
    expect(() => addMonths('2026-12-01', 1.5)).toThrow(RangeError)
  })
})

describe('compareMonths', () => {
  it('orders months', () => {
    expect(compareMonths('2026-01-01', '2026-02-01')).toBeLessThan(0)
    expect(compareMonths('2027-01-01', '2026-12-01')).toBeGreaterThan(0)
    expect(compareMonths('2026-05-01', '2026-05-01')).toBe(0)
  })
})

describe('monthLabel', () => {
  it('formats in pt-BR', () => {
    expect(monthLabel('2026-12-01')).toBe('dez/2026')
    expect(monthLabel('2027-01-01')).toBe('jan/2027')
    expect(monthLabel('2025-09-01')).toBe('set/2025')
  })

  it('rejects an invalid month', () => {
    expect(() => monthLabel('dez/2026')).toThrow('Invalid month')
  })
})

describe('isBetween', () => {
  it('is inclusive on both ends', () => {
    expect(isBetween('2026-03-01', '2026-03-01', '2026-09-01')).toBe(true)
    expect(isBetween('2026-09-01', '2026-03-01', '2026-09-01')).toBe(true)
    expect(isBetween('2026-06-01', '2026-03-01', '2026-09-01')).toBe(true)
  })

  it('excludes months outside the range', () => {
    expect(isBetween('2026-02-01', '2026-03-01', '2026-09-01')).toBe(false)
    expect(isBetween('2026-10-01', '2026-03-01', '2026-09-01')).toBe(false)
  })

  it('is open-ended without an end', () => {
    expect(isBetween('2099-01-01', '2026-03-01')).toBe(true)
    expect(isBetween('2099-01-01', '2026-03-01', null)).toBe(true)
    expect(isBetween('2026-02-01', '2026-03-01')).toBe(false)
  })
})

describe('monthsBetween', () => {
  it('counts whole months, across years, positive when b is later', () => {
    expect(monthsBetween('2026-11-01', '2027-02-01')).toBe(3)
    expect(monthsBetween('2026-05-01', '2026-05-01')).toBe(0)
    expect(monthsBetween('2027-02-01', '2026-11-01')).toBe(-3)
  })
})

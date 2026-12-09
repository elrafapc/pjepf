import { describe, expect, it } from 'vitest'
import { debtPace, isPaidOff, latestBalance, outstandingCents, percentPaid } from './debts.ts'

// Fake values only.
const balance = (month: string, balanceCents: number) => ({ month, balanceCents })

describe('outstanding balance', () => {
  it('is the latest update, whatever the order they come in', () => {
    const balances = [balance('2026-03-01', 70000), balance('2026-01-01', 90000), balance('2026-02-01', 80000)]
    expect(latestBalance(balances)).toEqual(balance('2026-03-01', 70000))
    expect(outstandingCents(100000, balances)).toBe(70000)
  })

  it('is the original amount while there is no update', () => {
    expect(latestBalance([])).toBeNull()
    expect(outstandingCents(100000, [])).toBe(100000)
  })
})

describe('percentPaid', () => {
  it('is the paid share in basis points, one decimal, half up', () => {
    expect(percentPaid(100000, 62500)).toBe(3750)
    expect(percentPaid(300000, 200000)).toBe(3330) // 33.33…% → 33,3%
    expect(percentPaid(200000, 1)).toBe(10000) // 99.9995% → 100,0%
    expect(percentPaid(1600, 1000)).toBe(3750)
  })

  it('stays between 0% and 100%', () => {
    expect(percentPaid(100000, 120000)).toBe(0)
    expect(percentPaid(100000, 0)).toBe(10000)
    expect(percentPaid(100000, 100000)).toBe(0)
    expect(percentPaid(0, 0)).toBe(0)
  })
})

describe('isPaidOff', () => {
  it('needs an update saying zero; no update is not paid off', () => {
    expect(isPaidOff(100000, [])).toBe(false)
    expect(isPaidOff(100000, [balance('2026-01-01', 50000)])).toBe(false)
    expect(isPaidOff(100000, [balance('2026-01-01', 50000), balance('2026-02-01', 0)])).toBe(true)
  })
})

describe('debtPace', () => {
  it('averages the monthly reduction and projects the payoff month', () => {
    const pace = debtPace([balance('2026-07-01', 100000), balance('2026-08-01', 90000), balance('2026-09-01', 80000)])
    expect(pace).toEqual({ monthlyReductionCents: 10000, monthsLeft: 8, payoffMonth: '2027-05-01' })
  })

  it('rounds the months left up and the monthly reduction half up', () => {
    // 1 000,01 over 2 months = 500,005 → 500,01 (half up); 25 000,00 left → 50 months (49,99…).
    const pace = debtPace([balance('2026-01-01', 2600001), balance('2026-03-01', 2500000)])
    expect(pace?.monthlyReductionCents).toBe(50001)
    expect(pace?.monthsLeft).toBe(50)
  })

  it('looks only at the last 6 updates', () => {
    const balances = [
      balance('2026-01-01', 900000), // would make the pace much faster if counted
      balance('2026-02-01', 500000),
      balance('2026-03-01', 490000),
      balance('2026-04-01', 480000),
      balance('2026-05-01', 470000),
      balance('2026-06-01', 460000),
      balance('2026-07-01', 450000),
    ]
    expect(debtPace(balances)?.monthlyReductionCents).toBe(10000)
  })

  it('divides by the months between updates, so a skipped month is not a month without payment', () => {
    const pace = debtPace([balance('2026-01-01', 100000), balance('2026-04-01', 70000)])
    expect(pace?.monthlyReductionCents).toBe(10000)
    expect(pace?.payoffMonth).toBe('2026-11-01')
  })

  it('is null with fewer than two updates, no fall, or nothing left', () => {
    expect(debtPace([])).toBeNull()
    expect(debtPace([balance('2026-01-01', 100000)])).toBeNull()
    expect(debtPace([balance('2026-01-01', 100000), balance('2026-02-01', 100000)])).toBeNull()
    expect(debtPace([balance('2026-01-01', 100000), balance('2026-02-01', 110000)])).toBeNull()
    expect(debtPace([balance('2026-01-01', 100000), balance('2026-02-01', 0)])).toBeNull()
  })
})

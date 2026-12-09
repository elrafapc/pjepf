import { describe, expect, it } from 'vitest'
import { personalToReceive } from './business.ts'
import { cardOutlook, dueStatus, runningBalance } from './dashboard.ts'

// Fake values only.
const MONTH = '2026-12-01'

describe('runningBalance', () => {
  const since = [
    { date: '2026-12-02', amountCents: -3_000 },
    { date: '2026-12-02', amountCents: 1_000 },
    { date: '2026-12-04', amountCents: -500 },
  ]

  it('walks from the balance before the month up to today', () => {
    // Now 7,500; before December 10,000.
    expect(runningBalance(7_500, since, MONTH, '2026-12-05')).toEqual([10_000, 8_000, 8_000, 7_500, 7_500])
  })

  it('covers a whole past month, undoing what happened after it', () => {
    const balances = runningBalance(7_500, [{ date: '2026-12-02', amountCents: -2_500 }], '2026-11-01', '2026-12-05')
    expect(balances).toHaveLength(30)
    expect(balances.at(-1)).toBe(10_000)
  })

  it('is empty for a month still ahead', () => {
    expect(runningBalance(7_500, [], '2027-01-01', '2026-12-05')).toEqual([])
  })
})

describe('dueStatus', () => {
  it.each([
    ['2026-12-08', { kind: 'late' }],
    ['2026-12-09', { kind: 'today' }],
    ['2026-12-10', { kind: 'upcoming', days: 1 }],
    ['2027-01-08', { kind: 'upcoming', days: 30 }],
    [null, { kind: 'none' }],
  ])('%s', (date, expected) => {
    expect(dueStatus(date, '2026-12-09')).toEqual(expected)
  })
})

describe('cardOutlook', () => {
  const card = { closingDay: 28, dueDay: 5 }
  const charge = (invoiceMonth: string, amountCents: number, type = 'expense') => ({ invoiceMonth, amountCents, type })
  const transactions = [
    charge('2027-01-01', -90_000),
    charge('2027-02-01', -40_000, 'preloaded_statement'),
    charge('2027-06-01', -10_000),
    charge('2027-07-01', -99_000),
  ]

  it('shows the open statement and the five after it', () => {
    const outlook = cardOutlook(card, transactions, MONTH, '2026-12-09')
    expect(outlook).toMatchObject({ invoiceMonth: '2027-01-01', dueDate: '2027-01-05', totalCents: 90_000, status: 'open' })
    expect(outlook.next.map((n) => n.totalCents)).toEqual([90_000, 40_000, 0, 0, 0, 10_000])
    expect(outlook.committedCents).toBe(140_000)
  })

  it('is paid once nothing is left, closed for a past month still unpaid', () => {
    const paid = [...transactions, charge('2027-01-01', 90_000, 'transfer')]
    expect(cardOutlook(card, paid, MONTH, '2026-12-09').status).toBe('paid')
    expect(cardOutlook(card, transactions, '2026-11-01', '2027-02-09').status).toBe('closed')
  })
})

describe('personalToReceive', () => {
  const item = (kind: 'business_revenue' | 'business_cost', amountCents: number, isOwnerSalary = false) => ({
    kind,
    amountCents,
    isOwnerSalary,
    status: 'pending' as const,
  })
  // Revenue 10,000, costs 3,000 (owner's salary 1,000) → net profit 7,000.
  const items = [item('business_revenue', 1_000_000), item('business_cost', 200_000), item('business_cost', 100_000, true)]

  it('is the pending salary plus the profit not yet distributed, never the revenue', () => {
    expect(personalToReceive(items, 0)).toBe(800_000)
    expect(personalToReceive(items, 400_000)).toBe(400_000)
  })

  it('drops the salary once received and never goes below zero', () => {
    const received = items.map((i) => (i.isOwnerSalary ? { ...i, status: 'done' as const } : i))
    expect(personalToReceive(received, 900_000)).toBe(0)
  })
})

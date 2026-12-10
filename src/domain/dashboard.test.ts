import { describe, expect, it } from 'vitest'
import { personalToReceive } from './business.ts'
import { cardOutlook, dueStatus, hasMonthData, runningBalance } from './dashboard.ts'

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

  const JAN = '2027-01-01'

  it('shows the statement due in the month and the five after it', () => {
    const outlook = cardOutlook(card, transactions, JAN, '2026-12-09')
    expect(outlook).toMatchObject({ invoiceMonth: JAN, dueDate: '2027-01-05', totalCents: 90_000, status: 'open' })
    expect(outlook.next.map((n) => n.totalCents)).toEqual([90_000, 40_000, 0, 0, 0, 10_000])
    expect(outlook.committedCents).toBe(140_000)
  })

  it('is paid once nothing is left, closed once its closing date has passed', () => {
    const paid = [...transactions, charge(JAN, 90_000, 'transfer')]
    expect(cardOutlook(card, paid, JAN, '2026-12-09').status).toBe('paid')
    expect(cardOutlook(card, transactions, JAN, '2027-02-09').status).toBe('closed')
  })

  // One recorded statement per month, from October on.
  const everyMonth = ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'].map((m, i) =>
    charge(`${m}-01`, -(i + 1) * 1_000),
  )
  const TODAY = '2026-12-10'

  describe.each([
    { closingDay: 25, dueDay: 5, day: '05' },
    { closingDay: 3, dueDay: 10, day: '10' },
  ])('closing $closingDay / due $dueDay', ({ closingDay, dueDay, day }) => {
    it.each([
      ['2026-10', 1_000],
      ['2026-11', 2_000],
      ['2026-12', 3_000],
      ['2027-01', 4_000],
    ])('%s shows the statement due in it', (month, totalCents) => {
      const outlook = cardOutlook({ closingDay, dueDay }, everyMonth, `${month}-01`, TODAY)
      expect(outlook).toMatchObject({ invoiceMonth: `${month}-01`, dueDate: `${month}-${day}`, totalCents })
    })
  })

  it('shows zero and "none" when the statement has no record, without falling back to another', () => {
    const outlook = cardOutlook({ closingDay: 25, dueDay: 5 }, [charge(JAN, -5_000)], '2026-11-01', TODAY)
    expect(outlook).toMatchObject({ invoiceMonth: '2026-11-01', totalCents: 0, status: 'none' })
  })

  it('starts the 6-month window at the statement due in the selected month', () => {
    const card25 = { closingDay: 25, dueDay: 5 }
    const nov = cardOutlook(card25, everyMonth, '2026-11-01', TODAY)
    expect(nov.next.map((n) => n.month)).toEqual([
      '2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01',
    ])
    expect(nov.next.map((n) => n.totalCents)).toEqual([2_000, 3_000, 4_000, 5_000, 6_000, 0])
    expect(nov.committedCents).toBe(20_000)
    const oct = cardOutlook(card25, everyMonth, '2026-10-01', TODAY)
    expect(oct.next[0]).toEqual({ month: '2026-10-01', totalCents: 1_000 })
    expect(oct.committedCents).toBe(21_000)
  })
})

describe('hasMonthData', () => {
  it('is false only before the household\'s first month', () => {
    expect(hasMonthData('2026-09-01', '2026-10-01', '2026-12-10')).toBe(false)
    expect(hasMonthData('2026-10-01', '2026-10-01', '2026-12-10')).toBe(true)
    expect(hasMonthData('2027-03-01', '2026-10-01', '2026-12-10')).toBe(true)
  })

  it('always counts the current month and later, even with no data or data starting ahead', () => {
    expect(hasMonthData('2026-12-01', null, '2026-12-10')).toBe(true)
    expect(hasMonthData('2026-11-01', null, '2026-12-10')).toBe(false)
    expect(hasMonthData('2026-12-01', '2027-02-01', '2026-12-10')).toBe(true)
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

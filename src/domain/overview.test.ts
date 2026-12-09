import { describe, expect, it } from 'vitest'
import { daysLeftInMonth, isUnidentifiedHigh, unidentified, unpaidBills } from './overview.ts'

// Fake values only.
const MONTH = '2026-12-01'

const item = (
  name: string,
  amountCents: number,
  status: 'pending' | 'done' = 'pending',
  dueDay?: number,
) => ({
  kind: 'fixed' as const,
  dueDay,
  name,
  amountCents,
  status,
  entryId: null,
  recurringItemId: name,
})

const charge = (accountId: string, amountCents: number, type = 'expense', invoiceMonth = MONTH) => ({
  accountId,
  amountCents,
  type,
  invoiceMonth,
})

describe('unpaidBills', () => {
  const cards = [
    { id: 'late', name: 'Cartão B', closingDay: 15, dueDay: 25 },
    { id: 'early', name: 'Cartão A', closingDay: 1, dueDay: 8 },
    { id: 'paid', name: 'Cartão C', closingDay: 1, dueDay: 5 },
  ]
  const statements = [
    charge('late', -30_000),
    charge('early', -20_000),
    charge('early', 5_000, 'transfer'),
    charge('paid', -10_000),
    charge('paid', 10_000, 'transfer'),
  ]

  it('sorts statements and items by due date, items without a due day last', () => {
    const items = [
      item('Sem dia', 1_000),
      item('Aluguel', 100_000, 'pending', 10),
      item('Luz', 9_000, 'done', 2),
      item('Escola', 2_000, 'pending', 31),
    ]
    const bills = unpaidBills(items, cards, statements, MONTH)
    expect(bills.map((bill) => [bill.name, bill.dueDate])).toEqual([
      ['Cartão A', '2026-12-08'],
      ['Aluguel', '2026-12-10'],
      ['Cartão B', '2026-12-25'],
      ['Escola', '2026-12-31'],
      ['Sem dia', null],
    ])
    expect(bills[0]!.amountCents).toBe(15_000)
  })

  it('ignores income and items with nothing to pay', () => {
    const income = { ...item('Receita', 500_000), kind: 'business_revenue' as never }
    expect(unpaidBills([income, item('Pulado', 0)], [], [], MONTH)).toEqual([])
  })
})

describe('unidentified', () => {
  it('adds checking adjustments of the month and card statement adjustments', () => {
    const month = [
      { accountId: 'checking', type: 'adjustment', amountCents: -7_000, date: '2026-12-03' },
      { accountId: 'checking', type: 'expense', amountCents: -1_000, date: '2026-12-03' },
      { accountId: 'business', type: 'adjustment', amountCents: -9_000, date: '2026-12-03' },
      { accountId: 'checking', type: 'adjustment', amountCents: -9_000, date: '2026-11-30' },
    ]
    const statements = [charge('card', -3_000, 'adjustment'), charge('card', -50_000)]
    expect(unidentified(month, statements, 'checking', ['card'], MONTH)).toEqual({
      checkingCents: -7_000,
      cardsCents: -3_000,
      totalCents: -10_000,
    })
  })

  it('never counts a pre-loaded statement or a purchase', () => {
    const statements = [charge('card', -80_000, 'preloaded_statement'), charge('card', -5_000)]
    expect(unidentified([], statements, 'checking', ['card'], MONTH).totalCents).toBe(0)
  })

  it('is high only above 5% of the envelope', () => {
    expect(isUnidentifiedHigh(-5_000, 100_000)).toBe(false)
    expect(isUnidentifiedHigh(-5_001, 100_000)).toBe(true)
    expect(isUnidentifiedHigh(5_001, 100_000)).toBe(true)
  })
})

describe('daysLeftInMonth', () => {
  it('counts today', () => {
    expect(daysLeftInMonth(MONTH, '2026-12-09')).toBe(23)
    expect(daysLeftInMonth(MONTH, '2026-12-31')).toBe(1)
  })

  it('is the whole month ahead of time and 0 afterwards', () => {
    expect(daysLeftInMonth('2027-02-01', '2026-12-09')).toBe(28)
    expect(daysLeftInMonth('2026-11-01', '2026-12-09')).toBe(0)
  })
})

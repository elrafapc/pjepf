import { describe, expect, it } from 'vitest'
import {
  installmentPlan,
  invoiceMonthFor,
  isStatementPayment,
  openInvoiceMonth,
  purchaseInstallments,
  purchasePreview,
  splitInstallments,
  statementAdjustment,
  statementDates,
  statementSummary,
  timelineMonths,
  type CardTransaction,
} from './installments.ts'

// Fake values only. Acceptance card: closes on the 5th, due on the 12th.
const CARD = { closingDay: 5, dueDay: 12 }

function tx(invoiceMonth: string | null, amountCents: number, type = 'expense'): CardTransaction {
  return { type, invoiceMonth, amountCents }
}

describe('invoiceMonthFor', () => {
  it('a purchase before closing goes to the statement due this month (12/03 → Dec)', () => {
    expect(invoiceMonthFor('2026-12-03', CARD)).toBe('2026-12-01')
  })

  it('a purchase on or after the closing day goes to the next statement', () => {
    expect(invoiceMonthFor('2026-12-05', CARD)).toBe('2027-01-01')
    expect(invoiceMonthFor('2026-12-06', CARD)).toBe('2027-01-01')
    expect(invoiceMonthFor('2026-12-31', CARD)).toBe('2027-01-01')
  })

  it('due day not after closing day: the due date is the month after closing', () => {
    const card = { closingDay: 28, dueDay: 5 }
    expect(invoiceMonthFor('2026-12-27', card)).toBe('2027-01-01')
    expect(invoiceMonthFor('2026-12-28', card)).toBe('2027-02-01')
    expect(invoiceMonthFor('2026-11-30', card)).toBe('2027-01-01')
  })

  it('a closing day past the end of the month closes on its last day', () => {
    const card = { closingDay: 31, dueDay: 10 }
    expect(invoiceMonthFor('2027-02-27', card)).toBe('2027-03-01')
    expect(invoiceMonthFor('2027-02-28', card)).toBe('2027-04-01')
  })

  it('rejects invalid days and dates', () => {
    expect(() => invoiceMonthFor('2026-12-03', { closingDay: 0, dueDay: 12 })).toThrow('closing')
    expect(() => invoiceMonthFor('2026-12-03', { closingDay: 5, dueDay: 32 })).toThrow('due')
    expect(() => invoiceMonthFor('03/12/2026', CARD)).toThrow('Invalid date')
  })
})

describe('statement rule (P-2 examples)', () => {
  it('closing 25, due 5: 24/12/2026 → due jan/2027; 25/12/2026 → due feb/2027', () => {
    const card = { closingDay: 25, dueDay: 5 }
    expect(invoiceMonthFor('2026-12-24', card)).toBe('2027-01-01')
    expect(invoiceMonthFor('2026-12-25', card)).toBe('2027-02-01')
  })

  it('closing 3, due 10: 02/03 → due mar; 03/03 → due apr', () => {
    const card = { closingDay: 3, dueDay: 10 }
    expect(invoiceMonthFor('2027-03-02', card)).toBe('2027-03-01')
    expect(invoiceMonthFor('2027-03-03', card)).toBe('2027-04-01')
  })

  it('closing 31 in February closes on the 28th (29th in a leap year)', () => {
    const card = { closingDay: 31, dueDay: 10 }
    expect(statementDates('2027-03-01', card).closingDate).toBe('2027-02-28')
    expect(invoiceMonthFor('2028-02-28', card)).toBe('2028-03-01')
    expect(invoiceMonthFor('2028-02-29', card)).toBe('2028-04-01')
  })
})

describe('purchasePreview', () => {
  const card = { closingDay: 25, dueDay: 5 }

  it('one-time: first and last statement are the same, with its due date', () => {
    expect(purchasePreview('2026-12-24', 10000, 1, card)).toEqual({
      invoiceMonth: '2027-01-01',
      dueDate: '2027-01-05',
      lastInvoiceMonth: '2027-01-01',
      count: 1,
      first: 10000,
      rest: 10000,
    })
  })

  it('3 installments: leftover cents on the first, last one two statements later', () => {
    expect(purchasePreview('2026-12-25', 10000, 3, card)).toEqual({
      invoiceMonth: '2027-02-01',
      dueDate: '2027-02-05',
      lastInvoiceMonth: '2027-04-01',
      count: 3,
      first: 3334,
      rest: 3333,
    })
  })

  it('without an amount yet it still says the statement', () => {
    expect(purchasePreview('2026-12-24', 0, 3, card)).toMatchObject({ invoiceMonth: '2027-01-01', first: 0, rest: 0 })
  })

  it('is null for a date being typed or an invalid count', () => {
    expect(purchasePreview('', 10000, 1, card)).toBeNull()
    expect(purchasePreview('2026-13-01', 10000, 1, card)).toBeNull()
    expect(purchasePreview('2026-12-24', 10000, 0, card)).toBeNull()
  })
})

describe('statementDates', () => {
  it('closes and is due in the same month when due comes after closing', () => {
    expect(statementDates('2026-12-01', CARD)).toEqual({ closingDate: '2026-12-05', dueDate: '2026-12-12' })
  })

  it('closes the month before when due comes first', () => {
    expect(statementDates('2027-01-01', { closingDay: 28, dueDay: 5 })).toEqual({
      closingDate: '2026-12-28',
      dueDate: '2027-01-05',
    })
  })

  it('clamps days to the end of the month', () => {
    expect(statementDates('2027-02-01', { closingDay: 30, dueDay: 31 })).toEqual({
      closingDate: '2027-02-28',
      dueDate: '2027-02-28',
    })
  })
})

describe('openInvoiceMonth', () => {
  it('is the statement a purchase today would go to', () => {
    expect(openInvoiceMonth('2026-12-04', CARD)).toBe('2026-12-01')
    expect(openInvoiceMonth('2026-12-09', CARD)).toBe('2027-01-01')
  })
})

describe('splitInstallments', () => {
  it('puts leftover cents on the first installment', () => {
    expect(splitInstallments(10_000, 3)).toEqual([3_334, 3_333, 3_333])
    expect(splitInstallments(10_001, 3)).toEqual([3_335, 3_333, 3_333])
    expect(splitInstallments(12_000, 6)).toEqual([2_000, 2_000, 2_000, 2_000, 2_000, 2_000])
  })

  it('a one-time purchase is a single installment', () => {
    expect(splitInstallments(4_590, 1)).toEqual([4_590])
  })

  it('always adds up to the total', () => {
    for (const [total, count] of [[1_000_003, 7], [99, 2], [24, 24]] as const) {
      expect(splitInstallments(total, count).reduce((sum, value) => sum + value, 0)).toBe(total)
    }
  })

  it('rejects invalid totals and counts', () => {
    expect(() => splitInstallments(0, 1)).toThrow('Invalid total')
    expect(() => splitInstallments(10.5, 1)).toThrow('Invalid total')
    expect(() => splitInstallments(100, 0)).toThrow('Invalid installment count')
    expect(() => splitInstallments(100, 25)).toThrow('Invalid installment count')
    expect(() => splitInstallments(2, 3)).toThrow('cannot be split')
  })
})

describe('purchaseInstallments', () => {
  it('12/06 in 3× of R$ 100.00 → Jan 33.34, Feb 33.33, Mar 33.33', () => {
    expect(purchaseInstallments('2026-12-06', 10_000, 3, CARD)).toEqual([
      { number: 1, count: 3, invoiceMonth: '2027-01-01', amountCents: 3_334 },
      { number: 2, count: 3, invoiceMonth: '2027-02-01', amountCents: 3_333 },
      { number: 3, count: 3, invoiceMonth: '2027-03-01', amountCents: 3_333 },
    ])
  })

  it('a one-time purchase on 12/03 lands on the Dec statement', () => {
    expect(purchaseInstallments('2026-12-03', 5_000, 1, CARD)).toEqual([
      { number: 1, count: 1, invoiceMonth: '2026-12-01', amountCents: 5_000 },
    ])
  })
})

describe('installmentPlan', () => {
  it('gives the first and the other installments', () => {
    expect(installmentPlan(10_000, 3)).toEqual({ first: 3_334, rest: 3_333, count: 3 })
    expect(installmentPlan(5_000, 1)).toEqual({ first: 5_000, rest: 5_000, count: 1 })
  })
})

describe('statementSummary', () => {
  const transactions = [
    tx('2026-12-01', -5_000),
    tx('2026-12-01', -3_334),
    tx('2026-12-01', -1_000, 'adjustment'),
    tx('2027-01-01', -3_333),
    tx(null, -999),
  ]

  it('is not recorded when nothing is on that statement', () => {
    expect(statementSummary(transactions, '2027-05-01')).toMatchObject({ totalCents: 0, status: 'empty', recorded: false })
  })

  it('adds the charges of that statement only', () => {
    expect(statementSummary(transactions, '2026-12-01')).toEqual({
      invoiceMonth: '2026-12-01',
      totalCents: 9_334,
      paidCents: 0,
      remainingCents: 9_334,
      status: 'open',
      recorded: true,
    })
  })

  it('counts a pre-loaded statement and a positive adjustment', () => {
    const summary = statementSummary([tx('2027-02-01', -80_000, 'preloaded_statement'), tx('2027-02-01', 500, 'adjustment')], '2027-02-01')
    expect(summary.totalCents).toBe(79_500)
  })

  it('adds a new purchase on top of a statement adjusted to the real amount', () => {
    const adjusted = [tx('2026-12-01', -5_000), tx('2026-12-01', -1_000, 'adjustment')]
    expect(statementSummary([...adjusted, tx('2026-12-01', -2_500)], '2026-12-01').totalCents).toBe(8_500)
  })

  it('subtracts payments: partial, then paid', () => {
    const partial = statementSummary([...transactions, tx('2026-12-01', 4_000, 'transfer')], '2026-12-01')
    expect(partial).toMatchObject({ paidCents: 4_000, remainingCents: 5_334, status: 'partial' })
    const paid = statementSummary([...transactions, tx('2026-12-01', 9_334, 'transfer')], '2026-12-01')
    expect(paid).toMatchObject({ remainingCents: 0, status: 'paid' })
  })

  it('overpaying never leaves a negative remaining', () => {
    expect(statementSummary([tx('2026-12-01', -100), tx('2026-12-01', 500, 'transfer')], '2026-12-01')).toMatchObject({
      remainingCents: 0,
      status: 'paid',
    })
  })

  it('is empty with nothing on it', () => {
    expect(statementSummary(transactions, '2027-05-01')).toMatchObject({ totalCents: 0, status: 'empty' })
  })
})

describe('isStatementPayment', () => {
  it('only the transfer leg is a payment', () => {
    expect(isStatementPayment({ type: 'transfer' })).toBe(true)
    for (const type of ['expense', 'adjustment', 'preloaded_statement']) expect(isStatementPayment({ type })).toBe(false)
  })
})

describe('statementAdjustment', () => {
  it('a higher real statement becomes a negative card adjustment (more owed)', () => {
    expect(statementAdjustment(9_334, 10_000)).toBe(-666)
  })

  it('a lower real statement becomes a positive one; equal is 0', () => {
    expect(statementAdjustment(9_334, 9_000)).toBe(334)
    expect(statementAdjustment(9_334, 9_334)).toBe(0)
  })
})

describe('timelineMonths', () => {
  it('lists the previous and open statements plus later committed installments', () => {
    const transactions = [tx('2027-01-01', -3_334), tx('2027-02-01', -3_333), tx('2027-03-01', -3_333)]
    expect(timelineMonths(transactions, '2026-12-01')).toEqual(['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01'])
  })

  it('keeps older statements only while something is left to pay', () => {
    const transactions = [
      tx('2026-08-01', -1_000),
      tx('2026-08-01', 1_000, 'transfer'),
      tx('2026-09-01', -2_000),
    ]
    expect(timelineMonths(transactions, '2026-12-01')).toEqual(['2026-09-01', '2026-11-01', '2026-12-01'])
  })
})

import { describe, expect, it } from 'vitest'
import { cardShownInMonth, pendingStatements } from './cardUse.ts'
import type { CardTransaction } from './installments.ts'

const NOV = '2026-11-01'
const DEC = '2026-12-01'
const JAN = '2027-01-01'
const FEB = '2027-02-01'

const purchase = (invoiceMonth: string, cents: number): CardTransaction => ({
  type: 'expense',
  amountCents: -cents,
  invoiceMonth,
})
const payment = (invoiceMonth: string, cents: number): CardTransaction => ({
  type: 'transfer',
  amountCents: cents,
  invoiceMonth,
})

describe('cardShownInMonth', () => {
  const off = { id: 'c', inUse: false }

  it('always shows a card in use, the flag being optional', () => {
    expect(cardShownInMonth({ id: 'c' }, [], DEC)).toBe(true)
    expect(cardShownInMonth({ id: 'c', inUse: true }, [], DEC)).toBe(true)
  })

  it('shows a card out of use only in months with something on it', () => {
    const transactions = [purchase(JAN, 5000), payment(FEB, 5000)]
    expect(cardShownInMonth(off, transactions, NOV)).toBe(false)
    expect(cardShownInMonth(off, transactions, DEC)).toBe(false)
    expect(cardShownInMonth(off, transactions, JAN)).toBe(true)
    expect(cardShownInMonth(off, transactions, FEB)).toBe(true)
    expect(cardShownInMonth(off, [], DEC)).toBe(false)
  })
})

describe('pendingStatements', () => {
  it('lists every statement with something left, oldest first', () => {
    const transactions = [purchase(FEB, 3000), purchase(DEC, 10000), payment(DEC, 4000), purchase(JAN, 2000), payment(JAN, 2000)]
    expect(pendingStatements(transactions)).toEqual([
      { month: DEC, remainingCents: 6000 },
      { month: FEB, remainingCents: 3000 },
    ])
  })

  it('is empty when everything is paid or there is nothing', () => {
    expect(pendingStatements([])).toEqual([])
    expect(pendingStatements([purchase(DEC, 100), payment(DEC, 100)])).toEqual([])
  })
})

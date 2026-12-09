import { describe, expect, it } from 'vitest'
import { isCategorySpending, spendingByCategory } from './spending.ts'

// Fake values only.
describe('isCategorySpending', () => {
  it('a categorized expense (daily or card purchase) is spending', () => {
    expect(isCategorySpending({ type: 'expense', categoryId: 'cat-1', amountCents: -100 })).toBe(true)
  })

  it('a statement payment, an uncategorized expense or an adjustment is not', () => {
    expect(isCategorySpending({ type: 'transfer', categoryId: null, amountCents: -10_000 })).toBe(false)
    expect(isCategorySpending({ type: 'expense', categoryId: null, amountCents: -100 })).toBe(false)
    expect(isCategorySpending({ type: 'adjustment', categoryId: null, amountCents: -100 })).toBe(false)
  })
})

describe('spendingByCategory', () => {
  it('adds daily expenses and card installments; paying the statement adds nothing', () => {
    const totals = spendingByCategory([
      // daily expense out of checking
      { type: 'expense', categoryId: 'market', amountCents: -4_590 },
      // card installments
      { type: 'expense', categoryId: 'market', amountCents: -3_334 },
      { type: 'expense', categoryId: 'pharmacy', amountCents: -1_000 },
      // statement payment: both legs of the transfer checking → card
      { type: 'transfer', categoryId: null, amountCents: -4_334 },
      { type: 'transfer', categoryId: null, amountCents: 4_334 },
    ])
    expect(Object.fromEntries(totals)).toEqual({ market: 7_924, pharmacy: 1_000 })
  })
})

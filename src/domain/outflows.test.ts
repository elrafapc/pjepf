import { describe, expect, it } from 'vitest'
import { isOutflow, outflowTotals, type OutflowItem } from './outflows.ts'

// Fake values only.
const items: OutflowItem[] = [
  { kind: 'fixed', amountCents: 100_000, status: 'done' },
  { kind: 'fixed', amountCents: 25_050, status: 'pending' },
  { kind: 'other_outflow', amountCents: 30_000, status: 'done' },
  { kind: 'other_outflow', amountCents: 4_500, status: 'pending' },
  { kind: 'business_cost', amountCents: 999_999, status: 'done' },
  { kind: 'personal_income', amountCents: 888_888, status: 'pending' },
]

describe('outflowTotals', () => {
  it('adds planned and paid of every outflow, ignoring income', () => {
    expect(outflowTotals(items)).toEqual({ plannedCents: 159_550, paidCents: 130_000, toPayCents: 29_550 })
  })

  it('totals one kind', () => {
    expect(outflowTotals(items, ['fixed'])).toEqual({ plannedCents: 125_050, paidCents: 100_000, toPayCents: 25_050 })
    expect(outflowTotals(items, ['other_outflow'])).toEqual({ plannedCents: 34_500, paidCents: 30_000, toPayCents: 4_500 })
  })

  it('is zero without items', () => {
    expect(outflowTotals([])).toEqual({ plannedCents: 0, paidCents: 0, toPayCents: 0 })
  })
})

describe('isOutflow', () => {
  it('is true only for fixed expenses and other outflows', () => {
    expect(isOutflow({ kind: 'fixed' })).toBe(true)
    expect(isOutflow({ kind: 'other_outflow' })).toBe(true)
    expect(isOutflow({ kind: 'business_cost' })).toBe(false)
    expect(isOutflow({ kind: 'personal_income' })).toBe(false)
    expect(isOutflow({ kind: 'business_revenue' })).toBe(false)
  })
})

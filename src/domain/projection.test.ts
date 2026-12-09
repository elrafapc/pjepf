import { describe, expect, it } from 'vitest'
import { projectMonthEnd, type ProjectionInput, type ProjectionItem } from './projection.ts'

// Fake values only.
function item(overrides: Partial<ProjectionItem>): ProjectionItem {
  return { kind: 'fixed', amountCents: 0, status: 'pending', isOwnerSalary: false, ...overrides }
}

function input(overrides: Partial<ProjectionInput> = {}): ProjectionInput {
  return {
    checkingBalanceCents: 0,
    items: [],
    profitReceived: false,
    cardsRemainingCents: 0,
    envelopeCents: 0,
    dailySpentCents: 0,
    savingsPlannedCents: 0,
    savingsTransferredCents: 0,
    ...overrides,
  }
}

describe('projectMonthEnd', () => {
  it('is the checking balance when nothing is pending', () => {
    expect(projectMonthEnd(input({ checkingBalanceCents: 123_456 }))).toEqual({
      checkingBalanceCents: 123_456,
      toReceiveCents: 0,
      toPayCents: 0,
      dailyRemainingCents: 0,
      savingsToTransferCents: 0,
      projectedCents: 123_456,
      shortfallCents: 0,
    })
  })

  it('adds the five lines', () => {
    const projection = projectMonthEnd(
      input({
        checkingBalanceCents: 300_000,
        items: [
          // Revenue 10,000 and costs 3,000 (owner's salary 1,000) → net profit 7,000.
          item({ kind: 'business_revenue', amountCents: 1_000_000 }),
          item({ kind: 'business_cost', amountCents: 200_000 }),
          item({ kind: 'business_cost', amountCents: 100_000, isOwnerSalary: true }),
          item({ kind: 'personal_income', amountCents: 50_000 }),
          item({ kind: 'personal_income', amountCents: 20_000, status: 'done' }),
          item({ kind: 'fixed', amountCents: 250_000 }),
          item({ kind: 'fixed', amountCents: 80_000, status: 'done' }),
          item({ kind: 'other_outflow', amountCents: 40_000 }),
        ],
        cardsRemainingCents: 210_000,
        envelopeCents: 150_000,
        dailySpentCents: 60_000,
        savingsPlannedCents: 120_000,
        savingsTransferredCents: 20_000,
      }),
    )
    // + 1,000 salary + 7,000 profit + 500 personal income
    expect(projection.toReceiveCents).toBe(850_000)
    // − 2,500 fixed − 400 other − 2,100 cards
    expect(projection.toPayCents).toBe(500_000)
    expect(projection.dailyRemainingCents).toBe(90_000)
    expect(projection.savingsToTransferCents).toBe(100_000)
    // 3,000 + 8,500 − 5,000 − 900 − 1,000
    expect(projection.projectedCents).toBe(460_000)
    expect(projection.shortfallCents).toBe(0)
  })

  it('leaves business revenue and costs other than the owner salary out', () => {
    const projection = projectMonthEnd(
      input({
        items: [
          item({ kind: 'business_revenue', amountCents: 100_000, status: 'done' }),
          item({ kind: 'business_cost', amountCents: 100_000 }),
        ],
      }),
    )
    expect(projection.toReceiveCents).toBe(0)
    expect(projection.toPayCents).toBe(0)
  })

  it('does not count the profit again once received, nor a loss', () => {
    const items = [item({ kind: 'business_revenue', amountCents: 500_000 })]
    expect(projectMonthEnd(input({ items, profitReceived: true })).toReceiveCents).toBe(0)
    expect(projectMonthEnd(input({ items })).toReceiveCents).toBe(500_000)
    const loss = [item({ kind: 'business_cost', amountCents: 500_000 })]
    expect(projectMonthEnd(input({ items: loss })).toReceiveCents).toBe(0)
  })

  it('never takes more than what is left of the envelope or the savings plan', () => {
    const projection = projectMonthEnd(
      input({ envelopeCents: 100_000, dailySpentCents: 130_000, savingsPlannedCents: 50_000, savingsTransferredCents: 80_000 }),
    )
    expect(projection.dailyRemainingCents).toBe(0)
    expect(projection.savingsToTransferCents).toBe(0)
  })

  it('reports the shortfall when the projection is negative', () => {
    const projection = projectMonthEnd(input({ checkingBalanceCents: 10_000, items: [item({ amountCents: 35_000 })] }))
    expect(projection.projectedCents).toBe(-25_000)
    expect(projection.shortfallCents).toBe(25_000)
  })

  it('updates when an item is marked paid: paying moves money from balance to nothing pending', () => {
    const pending = projectMonthEnd(input({ checkingBalanceCents: 100_000, items: [item({ amountCents: 30_000 })] }))
    const paid = projectMonthEnd(
      input({ checkingBalanceCents: 70_000, items: [item({ amountCents: 30_000, status: 'done' })] }),
    )
    expect(paid.projectedCents).toBe(pending.projectedCents)
    expect(paid.toPayCents).toBe(0)
  })
})

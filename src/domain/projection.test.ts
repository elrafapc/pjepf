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
    profitDistributedCents: 0,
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

  it('counts only the profit not yet distributed, nor a loss', () => {
    const items = [item({ kind: 'business_revenue', amountCents: 500_000 })]
    expect(projectMonthEnd(input({ items })).toReceiveCents).toBe(500_000)
    // Partial distribution: 2,000 of 5,000 already in checking.
    expect(projectMonthEnd(input({ items, profitDistributedCents: 200_000 })).toReceiveCents).toBe(300_000)
    expect(projectMonthEnd(input({ items, profitDistributedCents: 500_000 })).toReceiveCents).toBe(0)
    // Distributed more than planned: nothing more to come, never negative.
    expect(projectMonthEnd(input({ items, profitDistributedCents: 700_000 })).toReceiveCents).toBe(0)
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

  it("counts the owner's salary until it is paid, plus the undistributed profit", () => {
    // Revenue 10,000, costs 3,000 (owner's salary 1,000): net profit 7,000; 4,000 distributed.
    const items = [
      item({ kind: 'business_revenue', amountCents: 1_000_000, status: 'done' }),
      item({ kind: 'business_cost', amountCents: 200_000, status: 'done' }),
      item({ kind: 'business_cost', amountCents: 100_000, isOwnerSalary: true }),
    ]
    expect(projectMonthEnd(input({ items, profitDistributedCents: 400_000 })).toReceiveCents).toBe(400_000)
    const paid = items.map((entry) => ({ ...entry, status: 'done' as const }))
    expect(projectMonthEnd(input({ items: paid, profitDistributedCents: 400_000 })).toReceiveCents).toBe(300_000)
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

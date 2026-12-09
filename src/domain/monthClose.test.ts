import { describe, expect, it } from 'vitest'
import { closeSuggestion, defaultCloseBox, exceedsChecking, unpaidItems, type CloseBox } from './monthClose.ts'

// Fake values only.
describe('unpaidItems', () => {
  it('counts pending outflows only', () => {
    const unpaid = unpaidItems([
      { kind: 'fixed', amountCents: 250_000, status: 'pending' },
      { kind: 'other_outflow', amountCents: 10_000, status: 'pending' },
      { kind: 'fixed', amountCents: 99_000, status: 'done' },
      { kind: 'personal_income', amountCents: 500_000, status: 'pending' },
      { kind: 'business_cost', amountCents: 30_000, status: 'pending' },
    ])
    expect(unpaid).toEqual({ count: 2, totalCents: 260_000 })
  })

  it('is empty when everything is paid', () => {
    expect(unpaidItems([{ kind: 'fixed', amountCents: 1, status: 'done' }])).toEqual({ count: 0, totalCents: 0 })
  })
})

describe('closeSuggestion', () => {
  it('adds the missing savings to the positive economic balance', () => {
    expect(
      closeSuggestion({ savingsPlannedCents: 120_000, savingsTransferredCents: 20_000, economicBalanceCents: 30_000 }),
    ).toEqual({ missingSavingsCents: 100_000, leftoverCents: 30_000, suggestedCents: 130_000 })
  })

  it('ignores a negative economic balance and over-transferred savings', () => {
    expect(
      closeSuggestion({ savingsPlannedCents: 100_000, savingsTransferredCents: 150_000, economicBalanceCents: -5_000 }),
    ).toEqual({ missingSavingsCents: 0, leftoverCents: 0, suggestedCents: 0 })
  })
})

describe('defaultCloseBox', () => {
  const box = (id: string, name: string, balanceCents: number, goalCents: number | null): CloseBox => ({
    id,
    name,
    balanceCents,
    goalCents,
  })

  it('prefers the first box below its goal', () => {
    const boxes = [box('a', 'Viagem', 100, 100), box('b', 'Reserva', 50, 100), box('c', 'Excedente', 0, null)]
    expect(defaultCloseBox(boxes)?.id).toBe('b')
  })

  it('falls back to the Excedente box, then to the first one', () => {
    expect(defaultCloseBox([box('a', 'Viagem', 100, 100), box('c', ' excedente ', 0, null)])?.id).toBe('c')
    expect(defaultCloseBox([box('a', 'Viagem', 100, null), box('b', 'Reserva', 0, 0)])?.id).toBe('a')
  })

  it('is null without boxes', () => {
    expect(defaultCloseBox([])).toBeNull()
  })
})

describe('exceedsChecking', () => {
  it('compares with the checking balance', () => {
    expect(exceedsChecking(100, 100)).toBe(false)
    expect(exceedsChecking(101, 100)).toBe(true)
    expect(exceedsChecking(1, -50)).toBe(true)
  })
})

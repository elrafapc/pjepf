import { describe, expect, it } from 'vitest'
import {
  countUsage,
  dailySpending,
  envelopeRemaining,
  isDailySpending,
  monthEnvelope,
  sortByUsage,
  type DailyTransaction,
} from './daily.ts'

// Fake values only.
const CHECKING = 'checking-1'
const MONTH = '2026-12-01'

function tx(overrides: Partial<DailyTransaction>): DailyTransaction {
  return {
    accountId: CHECKING,
    type: 'expense',
    categoryId: 'cat-1',
    monthEntryId: null,
    competenceMonth: MONTH,
    amountCents: -10_000,
    ...overrides,
  }
}

describe('isDailySpending', () => {
  it('is a categorized checking expense outside the month plan', () => {
    expect(isDailySpending(tx({}), CHECKING)).toBe(true)
  })

  it('excludes plan expenses, uncategorized expenses, other accounts and other types', () => {
    expect(isDailySpending(tx({ monthEntryId: 'entry-1' }), CHECKING)).toBe(false)
    expect(isDailySpending(tx({ categoryId: null }), CHECKING)).toBe(false)
    expect(isDailySpending(tx({ accountId: 'card-1' }), CHECKING)).toBe(false)
    expect(isDailySpending(tx({ type: 'adjustment' }), CHECKING)).toBe(false)
    expect(isDailySpending(tx({ type: 'transfer' }), CHECKING)).toBe(false)
  })
})

describe('dailySpending', () => {
  it("adds the month's daily expenses as positive cents", () => {
    const transactions = [
      tx({ amountCents: -12_345 }),
      tx({ amountCents: -5_000, categoryId: 'cat-2' }),
      tx({ amountCents: -99_999, competenceMonth: '2026-11-01' }),
      tx({ amountCents: -200_000, monthEntryId: 'entry-1' }),
      tx({ amountCents: -7_000, accountId: 'card-1' }),
      tx({ amountCents: 300_000, type: 'income', categoryId: null }),
    ]
    expect(dailySpending(transactions, MONTH, CHECKING)).toBe(17_345)
  })

  it('is zero without daily expenses', () => {
    expect(dailySpending([], MONTH, CHECKING)).toBe(0)
  })
})

describe('envelope', () => {
  it("uses the month's override, else the household envelope", () => {
    expect(monthEnvelope(600_000)).toBe(600_000)
    expect(monthEnvelope(600_000, null)).toBe(600_000)
    expect(monthEnvelope(600_000, 450_000)).toBe(450_000)
    expect(monthEnvelope(600_000, 0)).toBe(0)
  })

  it('remaining = envelope − spent, negative when over', () => {
    expect(envelopeRemaining(600_000, 182_655)).toBe(417_345)
    expect(envelopeRemaining(600_000, 600_000)).toBe(0)
    expect(envelopeRemaining(600_000, 650_050)).toBe(-50_050)
  })
})

describe('category usage', () => {
  const categories = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]

  it('counts usage, ignoring uncategorized', () => {
    expect(countUsage(['b', 'c', null, 'b'])).toEqual(new Map([['b', 2], ['c', 1]]))
  })

  it('puts the most used first and keeps the given order for ties and unused', () => {
    const usage = new Map([['c', 3], ['b', 1], ['d', 3]])
    expect(sortByUsage(categories, usage).map((category) => category.id)).toEqual(['c', 'd', 'b', 'a'])
  })

  it('keeps the order without usage', () => {
    expect(sortByUsage(categories, new Map()).map((category) => category.id)).toEqual(['a', 'b', 'c', 'd'])
  })
})

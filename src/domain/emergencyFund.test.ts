import { describe, expect, it } from 'vitest'
import type { BudgetGroup, BudgetRow } from './budget.ts'
import {
  costAsOf,
  defaultCoverage,
  fundTrend,
  percentChange,
  shouldNotifySuggestion,
  suggestionChange,
  isCoverageMonths,
  median,
  monthlyCost,
  monthsForCost,
  personalCost,
  planCost,
  suggestedFund,
  type CostTransaction,
} from './emergencyFund.ts'

// Fake values only.
const MONTH = '2026-11-01'

function tx(overrides: Partial<CostTransaction>): CostTransaction {
  return {
    accountId: 'checking',
    type: 'expense',
    categoryId: null,
    monthEntryId: null,
    competenceMonth: MONTH,
    invoiceMonth: null,
    amountCents: -1_000,
    ...overrides,
  }
}

const cost = (transactions: CostTransaction[], month = MONTH) =>
  personalCost({ transactions, checkingId: 'checking', cardIds: ['card'], fixedEntryIds: new Set(['rent']) }, month)

const rent = tx({ monthEntryId: 'rent', amountCents: -200_000 })
const market = tx({ categoryId: 'food', amountCents: -50_000 })
const purchase = tx({ accountId: 'card', categoryId: 'food', invoiceMonth: MONTH, competenceMonth: '2026-10-01', amountCents: -30_000 })

describe('personalCost', () => {
  it('adds fixed expenses, daily spending and card purchases', () => {
    expect(cost([rent, market, purchase])).toBe(280_000)
  })

  it('counts a card purchase once, in its statement month', () => {
    expect(cost([purchase], '2026-10-01')).toBe(0)
    const installments = [MONTH, '2026-12-01'].map((invoiceMonth) => tx({ accountId: 'card', categoryId: 'food', invoiceMonth, amountCents: -500 }))
    expect(cost(installments)).toBe(500)
  })

  it('counts a pre-loaded statement: purchases known only by their total', () => {
    expect(cost([tx({ accountId: 'card', type: 'preloaded_statement', invoiceMonth: MONTH, amountCents: -70_000 })])).toBe(70_000)
  })

  it.each<[string, CostTransaction[]]>([
    ['deposits into savings boxes', [tx({ type: 'transfer', amountCents: -90_000 }), tx({ accountId: 'box', type: 'transfer', amountCents: 90_000 })]],
    ['statement payments', [tx({ type: 'transfer', amountCents: -30_000 }), tx({ accountId: 'card', type: 'transfer', invoiceMonth: MONTH, amountCents: 30_000 })]],
    ['Conta PJ costs', [tx({ accountId: 'business', monthEntryId: 'tax', amountCents: -60_000 })]],
    ['transfers from the Conta PJ to checking', [tx({ accountId: 'business', type: 'transfer', amountCents: -80_000 }), tx({ type: 'transfer', amountCents: 80_000 })]],
    ['other outflows', [tx({ monthEntryId: 'gift', amountCents: -15_000 })]],
    ['adjustments', [tx({ type: 'adjustment' }), tx({ accountId: 'card', type: 'adjustment', invoiceMonth: MONTH })]],
    ['other months', [tx({ categoryId: 'food', competenceMonth: '2026-10-01' })]],
  ])('leaves out %s', (_, excluded) => {
    expect(cost([market, ...excluded])).toBe(50_000)
  })
})

describe('median and monthlyCost', () => {
  it('an outlier month does not move the median much', () => {
    expect(median([500_000, 510_000, 490_000, 505_000, 495_000, 3_000_000])).toBe(502_500)
  })

  it('averages the two middle values, half up, and has none for an empty list', () => {
    expect(median([1, 2])).toBe(2)
    expect(median([])).toBeNull()
  })

  it('uses the months available when there are fewer than 6', () => {
    expect(monthlyCost([300_000, 100_000, 200_000], 999)).toEqual({ cents: 200_000, months: 3 })
  })

  it('a closed month with no spending has no data', () => {
    expect(monthlyCost([0, 200_000], 999)).toEqual({ cents: 200_000, months: 1 })
  })

  it('falls back to the plan without any month', () => {
    expect(monthlyCost([], 400_000)).toEqual({ cents: 400_000, months: 0 })
    expect(monthlyCost([0], 400_000)).toEqual({ cents: 400_000, months: 0 })
  })
})

describe('monthsForCost', () => {
  it('takes the last 6 closed months, newest first, and none still ahead', () => {
    const closed = ['2026-03-01', '2027-01-01', '2026-12-01', '2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01']
    expect(monthsForCost(closed, '2026-12-01')).toEqual(['2026-12-01', '2026-08-01', '2026-07-01', '2026-06-01', '2026-05-01', '2026-04-01'])
  })
})

describe('planCost', () => {
  const group = (id: string, kind: BudgetGroup['kind'], sort: number): BudgetGroup => ({
    id,
    name: id,
    kind,
    sort,
    archived: false,
    defaultValue: { type: 'amount', value: 0 },
  })
  const groups = [group('Fixos', 'items', 1), group('Cartões', 'cards', 2), group('Dia a dia', 'daily', 3), group('Poupança', 'savings', 4), group('Outros', 'items', 5)]
  const row = (index: number, allocatedCents: number, plannedCents: number) => ({ group: groups[index]!, allocatedCents, plannedCents }) as BudgetRow

  it('adds Fixos, Dia a dia and Cartões, each by the larger of given and committed', () => {
    const rows = [row(0, 300_000, 0), row(1, 0, 80_000), row(2, 200_000, 200_000), row(3, 150_000, 150_000), row(4, 50_000, 50_000)]
    expect(planCost({ rows }, groups)).toBe(580_000)
  })
})

describe('coverage and suggestion', () => {
  it('defaults by income profile', () => {
    expect(defaultCoverage('clt')).toBe(6)
    expect(defaultCoverage('cnpj')).toBe(12)
    expect(defaultCoverage('both')).toBe(12)
    expect(defaultCoverage(null)).toBe(12)
  })

  it('accepts only 3, 6 and 12 months', () => {
    expect([3, 6, 12].every(isCoverageMonths)).toBe(true)
    expect([0, 4, null, undefined, '6'].some(isCoverageMonths)).toBe(false)
  })

  it('rounds up to the next R$ 100 and keeps an exact amount', () => {
    expect(suggestedFund(502_501, 6)).toBe(3_020_000)
    expect(suggestedFund(500_000, 6)).toBe(3_000_000)
    expect(suggestedFund(1, 3)).toBe(10_000)
    expect(suggestedFund(0, 12)).toBe(0)
  })
})

describe('trend: the same rule as of 3 months ago', () => {
  const costs = new Map([
    ['2026-08-01', 400_000],
    ['2026-09-01', 400_000],
    ['2026-10-01', 500_000],
    ['2026-11-01', 600_000],
  ])
  const closed = [...costs.keys()]

  it('looks only at the months closed up to the as-of month', () => {
    expect(costAsOf(closed, costs, '2026-09-01')).toEqual({ cents: 400_000, months: 2 })
    expect(costAsOf(closed, costs, '2026-12-01')).toEqual({ cents: 450_000, months: 4 })
    expect(costAsOf(closed, costs, '2026-07-01')).toEqual({ cents: 0, months: 0 })
  })

  it('compares both suggestions and gives the cost as the reason', () => {
    const past = costAsOf(closed, costs, '2026-09-01')
    const now = costAsOf(closed, costs, '2026-12-01')
    expect(fundTrend(past, now, 6)).toEqual({ pastCents: 2_400_000, nowCents: 2_700_000, percent: 13, costPercent: 13 })
    expect(fundTrend(now, past, 6)).toMatchObject({ percent: -11, costPercent: -11 })
  })

  it('has no trend without closed months on both sides', () => {
    expect(fundTrend({ cents: 0, months: 0 }, { cents: 100, months: 1 }, 6)).toBeNull()
    expect(fundTrend({ cents: 100, months: 1 }, { cents: 100, months: 0 }, 6)).toBeNull()
  })

  it('rounds the percent half away from zero', () => {
    expect([percentChange(200, 201), percentChange(200, 199), percentChange(100, 100)]).toEqual([1, -1, 0])
  })
})

describe('"the suggestion changed": 10% and 30 days', () => {
  const now = new Date('2026-12-31T12:00:00Z')
  const last = (daysAgo: number) => ({
    suggestionCents: 1_000_000,
    at: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(),
    months: 6 as const,
  })

  it.each([
    [1_100_000, 30, true],
    [900_000, 30, true],
    [1_090_000, 30, false],
    [910_000, 90, false],
    [2_000_000, 29, false],
    [0, 90, false],
  ])('suggestion %i after %i days: %s', (suggestion, daysAgo, expected) => {
    expect(shouldNotifySuggestion(last(daysAgo), suggestion, now)).toBe(expected)
  })

  it('says nothing with nothing remembered', () => {
    expect(shouldNotifySuggestion(null, 1_000_000, now)).toBe(false)
  })

  it('blames the months covered when they changed, else the cost', () => {
    expect(suggestionChange(last(30), 1_200_000, 6)).toEqual({ percent: 20, reason: 'cost' })
    expect(suggestionChange(last(30), 2_000_000, 12)).toEqual({ percent: 100, reason: 'coverage', from: 6, to: 12 })
  })
})

describe('a yield is never a cost', () => {
  it('is left out wherever it is', () => {
    const yields = [
      tx({ accountId: 'box', type: 'yield', amountCents: 5_000 }),
      tx({ accountId: 'box', type: 'yield', amountCents: -5_000 }),
      tx({ type: 'yield', amountCents: 5_000 }),
    ]
    expect(cost([market, ...yields])).toBe(50_000)
  })
})

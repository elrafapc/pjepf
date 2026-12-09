import { describe, expect, it } from 'vitest'
import {
  BUDGET_GROUPS,
  DEFAULT_PERCENTAGES,
  buildBudget,
  cardsDue,
  hasContributions,
  isValidPercentages,
  parseBudgetPercent,
  percentagesTotal,
  resolvePercentages,
  savingsTransferred,
  type BudgetInput,
  type BudgetItem,
  type Percentages,
} from './budget.ts'

// Fake values only.
const MONTH = '2026-12-01'

function item(overrides: Partial<BudgetItem>): BudgetItem {
  return { kind: 'fixed', amountCents: 0, status: 'pending', isOwnerSalary: false, budgetGroup: null, ...overrides }
}

// Revenue 10,000.00, costs 3,000.00 (owner's salary 1,000.00) → personal income 8,000.00.
const INCOME: BudgetItem[] = [
  item({ kind: 'business_revenue', amountCents: 1_000_000 }),
  item({ kind: 'business_cost', amountCents: 200_000 }),
  item({ kind: 'business_cost', amountCents: 100_000, isOwnerSalary: true }),
]

function input(overrides: Partial<BudgetInput> = {}): BudgetInput {
  return {
    items: INCOME,
    percentages: { ...DEFAULT_PERCENTAGES },
    envelopeCents: 0,
    dailySpentCents: 0,
    cards: { totalCents: 0, paidCents: 0 },
    savingsTransferredCents: 0,
    ...overrides,
  }
}

function row(budget: ReturnType<typeof buildBudget>, group: string) {
  return budget.rows.find((entry) => entry.group === group)
}

describe('percentages', () => {
  it('defaults add up to 100%', () => {
    expect(DEFAULT_PERCENTAGES).toEqual({ fixed: 2800, cards: 2500, daily: 2200, contributions: 1000, savings: 1500, other: 0 })
    expect(percentagesTotal(DEFAULT_PERCENTAGES)).toBe(10_000)
    expect(isValidPercentages(DEFAULT_PERCENTAGES)).toBe(true)
  })

  it('rejects a sum other than 100%, negatives and fractions of a basis point', () => {
    expect(isValidPercentages({ ...DEFAULT_PERCENTAGES, other: 100 })).toBe(false)
    expect(isValidPercentages({ ...DEFAULT_PERCENTAGES, fixed: 3800, other: -1000 })).toBe(false)
    expect(isValidPercentages({ ...DEFAULT_PERCENTAGES, fixed: 2799.5, other: 0.5 })).toBe(false)
  })

  it('parses pt-BR percents, 0 included', () => {
    expect(parseBudgetPercent('28')).toBe(2800)
    expect(parseBudgetPercent('12,5')).toBe(1250)
    expect(parseBudgetPercent('0')).toBe(0)
    expect(parseBudgetPercent(' 100 %')).toBe(10_000)
    expect(parseBudgetPercent('100,01')).toBeNull()
    expect(parseBudgetPercent('')).toBeNull()
    expect(parseBudgetPercent('-5')).toBeNull()
    expect(parseBudgetPercent('abc')).toBeNull()
  })
})

describe('resolvePercentages', () => {
  const global: Percentages = { fixed: 3000, cards: 2000, daily: 2000, contributions: 1000, savings: 2000, other: 0 }
  const globalRows = BUDGET_GROUPS.map((group) => ({ month: null, group, percent: global[group] }))

  it('uses the built-in defaults when nothing is saved', () => {
    expect(resolvePercentages([], MONTH)).toEqual({ percentages: DEFAULT_PERCENTAGES, source: 'default' })
  })

  it('uses the household default when the month has no override', () => {
    expect(resolvePercentages(globalRows, MONTH)).toEqual({ percentages: global, source: 'global' })
  })

  it('a monthly override wins in its month only', () => {
    const override = BUDGET_GROUPS.map((group) => ({
      month: '2026-11-01',
      group,
      percent: group === 'fixed' ? 4000 : group === 'savings' ? 1000 : global[group],
    }))
    const rows = [...globalRows, ...override]
    expect(resolvePercentages(rows, '2026-11-01')).toEqual({
      percentages: { ...global, fixed: 4000, savings: 1000 },
      source: 'month',
    })
    expect(resolvePercentages(rows, '2026-10-01').source).toBe('global')
    expect(resolvePercentages(rows, MONTH).percentages).toEqual(global)
  })

  it('with a null month resolves the household default', () => {
    expect(resolvePercentages([...globalRows, { month: MONTH, group: 'fixed', percent: 9000 }], null)).toEqual({
      percentages: global,
      source: 'global',
    })
  })
})

describe('cardsDue', () => {
  const tx = (accountId: string, amountCents: number, type = 'expense', invoiceMonth: string | null = MONTH) => ({
    accountId,
    amountCents,
    type,
    invoiceMonth,
  })

  it('adds the statements due in the month across the given cards', () => {
    const transactions = [
      tx('card-1', -30_000),
      tx('card-1', -20_000, 'preloaded_statement'),
      tx('card-1', 10_000, 'transfer'),
      tx('card-2', -15_000),
      tx('card-2', -99_000, 'expense', '2027-01-01'),
      tx('card-archived', -50_000),
    ]
    expect(cardsDue(transactions, ['card-1', 'card-2'], MONTH)).toEqual({
      totalCents: 65_000,
      paidCents: 10_000,
      remainingCents: 55_000,
    })
  })

  it('is zero without cards', () => {
    expect(cardsDue([], [], MONTH)).toEqual({ totalCents: 0, paidCents: 0, remainingCents: 0 })
  })
})

describe('savingsTransferred', () => {
  const tx = (accountId: string, type: string, amountCents: number, competenceMonth = MONTH) => ({
    accountId,
    type,
    amountCents,
    competenceMonth,
  })

  it('counts deposits into savings boxes in the month only', () => {
    const transactions = [
      tx('box-1', 'transfer', 50_000),
      tx('checking-1', 'transfer', -50_000),
      tx('box-2', 'transfer', 20_000),
      tx('box-1', 'yield', 1_000),
      tx('box-1', 'withdrawal', -5_000),
      tx('box-1', 'transfer', 70_000, '2026-11-01'),
      tx('checking-1', 'transfer', 5_000),
    ]
    expect(savingsTransferred(transactions, ['box-1', 'box-2'], MONTH)).toBe(70_000)
  })
})

describe('buildBudget', () => {
  it('base 8,000.00 and Fixed 28% → allocated 2,240.00', () => {
    const budget = buildBudget(input())
    expect(budget.baseCents).toBe(800_000)
    expect(row(budget, 'fixed')?.allocatedCents).toBe(224_000)
    expect(row(budget, 'cards')?.allocatedCents).toBe(200_000)
    expect(row(budget, 'daily')?.allocatedCents).toBe(176_000)
    expect(row(budget, 'savings')?.allocatedCents).toBe(120_000)
    expect(row(budget, 'other')?.allocatedCents).toBe(0)
  })

  it('outflow groups plan their items and count the paid ones', () => {
    const budget = buildBudget(
      input({
        items: [
          ...INCOME,
          item({ kind: 'fixed', amountCents: 150_000, status: 'done' }),
          item({ kind: 'fixed', amountCents: 50_000 }),
          item({ kind: 'other_outflow', amountCents: 30_000, status: 'done' }),
          item({ kind: 'other_outflow', amountCents: 80_000, budgetGroup: 'contributions' }),
        ],
      }),
    )
    expect(row(budget, 'fixed')).toEqual({
      group: 'fixed',
      percent: 2800,
      allocatedCents: 224_000,
      plannedCents: 200_000,
      paidCents: 150_000,
      leftoverCents: 24_000,
      over: false,
    })
    expect(row(budget, 'contributions')).toMatchObject({ allocatedCents: 80_000, plannedCents: 80_000, paidCents: 0, over: false })
    // Other is 0% by default: anything planned there is an overspend.
    expect(row(budget, 'other')).toMatchObject({ plannedCents: 30_000, paidCents: 30_000, leftoverCents: -30_000, over: true })
    expect(budget.unallocated).toBeNull()
  })

  it('alerts when planned goes over allocated', () => {
    const budget = buildBudget(input({ items: [...INCOME, item({ kind: 'fixed', amountCents: 224_001 })] }))
    expect(row(budget, 'fixed')).toMatchObject({ leftoverCents: -1, over: true })
  })

  it('cards plan the statements due; daily the envelope; savings its allocation', () => {
    const budget = buildBudget(
      input({
        envelopeCents: 150_000,
        dailySpentCents: 40_000,
        cards: { totalCents: 210_000, paidCents: 100_000 },
        savingsTransferredCents: 50_000,
      }),
    )
    expect(row(budget, 'cards')).toMatchObject({ plannedCents: 210_000, paidCents: 100_000, leftoverCents: -10_000, over: true })
    expect(row(budget, 'daily')).toMatchObject({ plannedCents: 150_000, paidCents: 40_000, leftoverCents: 26_000, over: false })
    expect(row(budget, 'savings')).toMatchObject({ plannedCents: 120_000, paidCents: 50_000, leftoverCents: 0, over: false })
  })

  it('hides contributions without items and reports its % as unallocated', () => {
    const budget = buildBudget(input())
    expect(budget.rows.map((entry) => entry.group)).toEqual(['fixed', 'cards', 'daily', 'savings', 'other'])
    expect(budget.unallocated).toEqual({ percent: 1000, cents: 80_000 })
  })

  it('reports nothing unallocated when the hidden contributions % is 0', () => {
    const budget = buildBudget(input({ percentages: { ...DEFAULT_PERCENTAGES, contributions: 0, other: 1000 } }))
    expect(budget.unallocated).toBeNull()
  })

  it('economic balance = personal income − total planned', () => {
    const budget = buildBudget(
      input({
        items: [...INCOME, item({ kind: 'fixed', amountCents: 200_000 })],
        envelopeCents: 150_000,
        cards: { totalCents: 100_000, paidCents: 0 },
      }),
    )
    // 2,000 fixed + 1,000 cards + 1,500 daily + 1,200 savings = 5,700
    expect(budget.totalPlannedCents).toBe(570_000)
    expect(budget.economicBalanceCents).toBe(230_000)
  })

  it('allocates nothing when the business lost money', () => {
    const budget = buildBudget(
      input({
        items: [item({ kind: 'business_revenue', amountCents: 100_000 }), item({ kind: 'business_cost', amountCents: 300_000 })],
      }),
    )
    expect(budget.baseCents).toBe(-200_000)
    expect(budget.rows.every((entry) => entry.allocatedCents === 0)).toBe(true)
  })

  it('a personal-income item is not part of the base (ADR-016)', () => {
    const budget = buildBudget(input({ items: [...INCOME, item({ kind: 'personal_income', amountCents: 50_000 })] }))
    expect(budget.baseCents).toBe(800_000)
  })
})

describe('hasContributions', () => {
  it('needs an outflow in the contributions group', () => {
    expect(hasContributions([item({ kind: 'fixed' })])).toBe(false)
    expect(hasContributions([item({ kind: 'other_outflow', budgetGroup: 'contributions' })])).toBe(true)
  })
})

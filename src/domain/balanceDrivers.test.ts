import { describe, expect, it } from 'vitest'
import { balanceDrivers } from './balanceDrivers.ts'
import { buildBudget, type BudgetGroup, type BudgetInput } from './budget.ts'

// Fake values only. Base 10,000.00.
const percent = (id: string, name: string, kind: BudgetGroup['kind'], value: number, sort: number): BudgetGroup => ({
  id,
  name,
  kind,
  defaultValue: { type: 'percent', value },
  sort,
  archived: false,
})

const GROUPS = [
  percent('fixed', 'Fixos', 'items', 3000, 1),
  percent('cards', 'Cartões', 'cards', 1260, 2),
  percent('daily', 'Dia a dia', 'daily', 2000, 3),
  percent('savings', 'Poupança', 'savings', 3520, 4),
  percent('other', 'Outros', 'items', 220, 5),
]

type Item = BudgetInput['items'][number]
const income: Item = {
  kind: 'business_revenue',
  amountCents: 1_000_000,
  status: 'pending',
  isOwnerSalary: false,
  budgetGroupId: null,
}
const outflow = (budgetGroupId: string, amountCents: number): Item => ({ ...income, kind: 'fixed', amountCents, budgetGroupId })

function budget(overrides: Partial<BudgetInput> = {}) {
  return buildBudget({
    groups: GROUPS,
    monthValues: [],
    items: [income],
    dailySpentCents: 0,
    cards: { totalCents: 0, paidCents: 0 },
    savingsTransferredCents: 0,
    ...overrides,
  })
}

const savingsAt = (value: number) => [{ groupId: 'savings', value: { type: 'percent' as const, value } }]

describe('balanceDrivers', () => {
  it('compares a group over its allocation: plan share vs planned share, and the R$ above', () => {
    expect(balanceDrivers(budget({ cards: { totalCents: 400_000, paidCents: 0 } }))).toEqual([
      { groupId: 'cards', name: 'Cartões', type: 'over', planShare: 1260, monthShare: 4000, impactCents: 274_000 },
    ])
  })

  it('compares savings with its target: negative impact when allocated below it', () => {
    expect(balanceDrivers(budget({ monthValues: savingsAt(800) }))).toEqual([
      { groupId: 'savings', name: 'Poupança', type: 'savings', planShare: 3520, monthShare: 800, impactCents: -272_000 },
    ])
  })

  it('ranks by the size of the R$ impact, whatever the sign, and keeps the top 3', () => {
    const drivers = balanceDrivers(
      budget({
        items: [income, outflow('fixed', 350_000), outflow('other', 922_000)],
        cards: { totalCents: 400_000, paidCents: 0 },
        monthValues: savingsAt(800),
      }),
    )
    expect(drivers.map((driver) => [driver.groupId, driver.impactCents])).toEqual([
      ['other', 900_000],
      ['cards', 274_000],
      ['savings', -272_000],
    ])
  })

  it('leaves out groups within the plan and savings at or above target', () => {
    expect(balanceDrivers(budget({ items: [income, outflow('fixed', 100_000)], monthValues: savingsAt(4000) }))).toEqual([])
  })

  it('has no drivers without a positive base', () => {
    expect(balanceDrivers(budget({ items: [], cards: { totalCents: 5_000, paidCents: 0 } }))).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { personalIncome } from './business.ts'
import { outflowGroup } from './outflows.ts'
import {
  allowedBases,
  formatPercent,
  parsePercent,
  percentCaption,
  percentNumber,
  percentOf,
} from './percent.ts'
import {
  buildMonth,
  isSkipped,
  type MonthEntryInput,
  type RecurringAmountInput,
  type RecurringItemInput,
} from './recurrence.ts'

// Fake values only.
const MAR = '2026-03-01'

function item(overrides: Partial<RecurringItemInput> & Pick<RecurringItemInput, 'id' | 'kind'>): RecurringItemInput {
  return {
    name: overrides.id,
    default_amount_cents: 0,
    start_month: '2026-01-01',
    end_month: null,
    is_owner_salary: false,
    category_id: null,
    ...overrides,
  }
}

const revenue = (cents: number) => item({ id: 'revenue', kind: 'business_revenue', default_amount_cents: cents })
const salary = (cents: number) =>
  item({ id: 'salary', kind: 'business_cost', default_amount_cents: cents, is_owner_salary: true })
const accountant = (cents: number) => item({ id: 'accountant', kind: 'business_cost', default_amount_cents: cents })
const das = item({ id: 'das', kind: 'business_cost', amount_type: 'percent', percent: 600, base: 'gross_revenue' })
const tithe = item({
  id: 'tithe',
  kind: 'other_outflow',
  amount_type: 'percent',
  percent: 1000,
  base: 'personal_income',
  budget_group: 'contributions',
})

function entry(overrides: Partial<MonthEntryInput> & Pick<MonthEntryInput, 'recurring_item_id'>): MonthEntryInput {
  return {
    id: `entry-${overrides.recurring_item_id}`,
    month: MAR,
    kind: 'other_outflow',
    name: null,
    amount_cents: null,
    status: 'pending',
    transaction_id: null,
    ...overrides,
  }
}

function amountOf(id: string, month: string, items: RecurringItemInput[], amounts: RecurringAmountInput[] = [], entries: MonthEntryInput[] = []) {
  return buildMonth(month, items, amounts, entries).find((row) => row.recurringItemId === id)?.amountCents
}

describe('percentOf', () => {
  it('10% of personal income 8,000.00 → 800.00', () => {
    expect(percentOf(800000, 1000)).toBe(80000)
  })

  it('6% of revenue 10,000.00 → 600.00', () => {
    expect(percentOf(1000000, 600)).toBe(60000)
  })

  it('rounds half up to the cent', () => {
    expect(percentOf(123455, 1000)).toBe(12346)
    expect(percentOf(123454, 1000)).toBe(12345)
  })

  it('is 0 on a zero or negative base (a loss)', () => {
    expect(percentOf(0, 1000)).toBe(0)
    expect(percentOf(-50000, 1000)).toBe(0)
  })
})

describe('allowedBases', () => {
  it('business costs use gross revenue only', () => {
    expect(allowedBases('business_cost')).toEqual(['gross_revenue'])
  })

  it('personal outflows use net profit or personal income', () => {
    expect(allowedBases('fixed')).toEqual(['net_profit', 'personal_income'])
    expect(allowedBases('other_outflow')).toEqual(['net_profit', 'personal_income'])
  })

  it('revenue and personal income are always fixed', () => {
    expect(allowedBases('business_revenue')).toEqual([])
    expect(allowedBases('personal_income')).toEqual([])
  })
})

describe('parsing and formatting', () => {
  it.each([
    ['10', 1000],
    ['6,5', 650],
    ['6.5', 650],
    ['0,25', 25],
    ['10%', 1000],
    [' 100 ', 10000],
  ])('parsePercent("%s") = %i', (input, expected) => {
    expect(parsePercent(input)).toBe(expected)
  })

  it.each(['', '0', '0,00', '100,01', '101', 'abc', '1,234', '-5'])('parsePercent("%s") is null', (input) => {
    expect(parsePercent(input)).toBeNull()
  })

  it('formats basis points in pt-BR', () => {
    expect(formatPercent(1000)).toBe('10%')
    expect(formatPercent(650)).toBe('6,5%')
    expect(formatPercent(25)).toBe('0,25%')
    expect(percentNumber(1050)).toBe('10,5')
  })

  it('captions name the base', () => {
    expect(percentCaption(1000, 'personal_income')).toBe('10% da renda pessoal')
    expect(percentCaption(600, 'gross_revenue')).toBe('6% da receita do CNPJ')
    expect(percentCaption(1000, 'net_profit')).toBe('10% do lucro do CNPJ')
  })
})

describe('buildMonth — percent items', () => {
  it('DAS 6% of revenue 10,000.00 → 600.00', () => {
    expect(amountOf('das', MAR, [revenue(1000000), das])).toBe(60000)
  })

  it('10% of personal income 8,000.00 → 800.00', () => {
    // revenue 10,000 − costs 3,000 (salary 1,000) → net profit 7,000; personal income 8,000
    const items = [revenue(1000000), salary(100000), accountant(200000), tithe]
    expect(personalIncome(buildMonth(MAR, items, [], []))).toBe(800000)
    expect(amountOf('tithe', MAR, items)).toBe(80000)
  })

  it('a percent business cost lowers net profit before personal outflows are computed', () => {
    // revenue 10,000; DAS 600; salary 1,000 → net profit 8,400; personal income 9,400
    const items = [revenue(1000000), salary(100000), das, tithe]
    expect(amountOf('tithe', MAR, items)).toBe(94000)
    const onProfit = { ...tithe, id: 'p', base: 'net_profit' as const }
    expect(amountOf('p', MAR, [...items, onProfit])).toBe(84000)
  })

  it('recalculates when its base changes in that month only', () => {
    const items = [revenue(1000000), das]
    const raiseInMar = [entry({ recurring_item_id: 'revenue', kind: 'business_revenue', amount_cents: 2000000 })]
    expect(amountOf('das', MAR, items, [], raiseInMar)).toBe(120000)
    expect(amountOf('das', '2026-02-01', items, [], raiseInMar)).toBe(60000)
    expect(amountOf('das', '2026-04-01', items, [], raiseInMar)).toBe(60000)
  })

  it('"Pular este mês" (entry amount 0) sets that month to 0 and no other', () => {
    const items = [revenue(1000000), salary(100000), tithe]
    const skipMar = [entry({ recurring_item_id: 'tithe', amount_cents: 0 })]
    const mar = buildMonth(MAR, items, [], skipMar).find((row) => row.recurringItemId === 'tithe')!
    expect(mar.amountCents).toBe(0)
    expect(isSkipped(mar)).toBe(true)
    expect(amountOf('tithe', '2026-02-01', items, [], skipMar)).toBe(100000)
    expect(amountOf('tithe', '2026-04-01', items, [], skipMar)).toBe(100000)
  })

  it('a paid entry without an amount keeps computing from the base', () => {
    const items = [revenue(1000000), das]
    const paid = [entry({ recurring_item_id: 'das', kind: 'business_cost', status: 'done' })]
    const row = buildMonth(MAR, items, [], paid).find((r) => r.recurringItemId === 'das')!
    expect(row).toMatchObject({ amountCents: 60000, status: 'done' })
    expect(isSkipped(row)).toBe(false)
  })

  it('"Alterar % a partir deste mês" applies from that month on', () => {
    const items = [revenue(1000000), das]
    const changes: RecurringAmountInput[] = [
      { recurring_item_id: 'das', from_month: MAR, amount_cents: null, percent: 800 },
    ]
    expect(amountOf('das', '2026-02-01', items, changes)).toBe(60000)
    expect(amountOf('das', MAR, items, changes)).toBe(80000)
    expect(amountOf('das', '2026-06-01', items, changes)).toBe(80000)
    const row = buildMonth(MAR, items, changes, []).find((r) => r.recurringItemId === 'das')!
    expect(row).toMatchObject({ percent: 800, amountSource: 'amount_change', amountType: 'percent', base: 'gross_revenue' })
  })

  it('a fixed item ignores percent changes and a percent item ignores amount changes', () => {
    const items = [revenue(1000000), das]
    const changes: RecurringAmountInput[] = [
      { recurring_item_id: 'das', from_month: MAR, amount_cents: 5, percent: null },
      { recurring_item_id: 'revenue', from_month: MAR, amount_cents: null, percent: 500 },
    ]
    expect(amountOf('das', MAR, items, changes)).toBe(60000)
    expect(amountOf('revenue', MAR, items, changes)).toBe(1000000)
  })

  it('is 0 when the business lost money', () => {
    const items = [revenue(100000), accountant(300000), { ...tithe, base: 'net_profit' as const }]
    expect(amountOf('tithe', MAR, items)).toBe(0)
  })

  it('fixed items carry no percent and take their group by kind', () => {
    const row = buildMonth(MAR, [item({ id: 'rent', kind: 'fixed', default_amount_cents: 100 })], [], [])[0]!
    expect(row).toMatchObject({ amountType: 'fixed', percent: null, base: null, budgetGroup: null })
    expect(outflowGroup(row)).toBe('fixed')
    expect(outflowGroup({ kind: 'other_outflow', budgetGroup: null })).toBe('other')
    expect(outflowGroup({ kind: 'other_outflow', budgetGroup: 'contributions' })).toBe('contributions')
  })

  it('a one-off keeps its budget group', () => {
    const offering = entry({ recurring_item_id: null, name: 'Oferta', amount_cents: 5000, budget_group: 'contributions' })
    expect(buildMonth(MAR, [], [], [offering])[0]).toMatchObject({ budgetGroup: 'contributions', amountType: 'fixed' })
  })
})

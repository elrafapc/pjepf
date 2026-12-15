import { describe, expect, it } from 'vitest'
import type { BudgetGroup } from './budget.ts'
import type { MonthEntryInput, RecurringItemInput } from './recurrence.ts'
import { buildYear, monthsOfYear, selectableYears, type YearInput, type YearTransaction } from './year.ts'

// Fake values only, all in cents.
const INCOME = 1_000_000
const RENT = 200_000
const ENVELOPE = 500_000
const SAVINGS_PLAN = 200_000 // 20% of the income

const group = (overrides: Partial<BudgetGroup> & Pick<BudgetGroup, 'id' | 'name' | 'kind'>): BudgetGroup => ({
  defaultValue: { type: 'percent', value: 0 },
  sort: 0,
  archived: false,
  ...overrides,
})
const GROUPS = [
  group({ id: 'g-fixos', name: 'Fixos', kind: 'items', sort: 1 }),
  group({ id: 'g-cartoes', name: 'Cartões', kind: 'cards', sort: 2 }),
  group({ id: 'g-dia', name: 'Dia a dia', kind: 'daily', sort: 3, defaultValue: { type: 'amount', value: ENVELOPE } }),
  group({ id: 'g-poup', name: 'Poupança', kind: 'savings', sort: 4, defaultValue: { type: 'percent', value: 2000 } }),
  group({ id: 'g-outros', name: 'Outros', kind: 'items', sort: 5 }),
]

function item(overrides: Partial<RecurringItemInput> & Pick<RecurringItemInput, 'id' | 'kind' | 'name' | 'default_amount_cents'>): RecurringItemInput {
  return { start_month: '2026-01-01', end_month: null, is_owner_salary: false, category_id: null, ...overrides }
}
const SALARY = item({ id: 'i-salary', kind: 'personal_income', name: 'Salário', default_amount_cents: INCOME, is_salary: true })
const RENT_ITEM = item({ id: 'i-rent', kind: 'fixed', name: 'Aluguel', default_amount_cents: RENT })

function tx(overrides: Partial<YearTransaction> & Pick<YearTransaction, 'id' | 'accountId' | 'type' | 'amountCents' | 'competenceMonth'>): YearTransaction {
  return { categoryId: null, monthEntryId: null, invoiceMonth: null, ...overrides }
}

const ACCOUNTS: YearInput['accounts'] = [
  { id: 'a-check', type: 'checking', name: 'Conta corrente' },
  { id: 'a-box', type: 'savings', name: 'Reserva' },
  { id: 'a-card', type: 'card', name: 'Cartão A' },
]

const TRANSACTIONS: YearTransaction[] = [
  // Daily spending out of checking (competence month).
  tx({ id: 't1', accountId: 'a-check', type: 'expense', amountCents: -30_000, competenceMonth: '2026-03-01', categoryId: 'c-a' }),
  tx({ id: 't2', accountId: 'a-check', type: 'expense', amountCents: -120_000, competenceMonth: '2026-04-01', categoryId: 'c-b' }),
  // A purchase on the March statement, its payment (card and checking legs) and a pre-loaded February statement.
  tx({ id: 't3', accountId: 'a-card', type: 'expense', amountCents: -50_000, competenceMonth: '2026-02-01', invoiceMonth: '2026-03-01', categoryId: 'c-a' }),
  tx({ id: 't4', accountId: 'a-card', type: 'transfer', amountCents: 50_000, competenceMonth: '2026-03-01', invoiceMonth: '2026-03-01' }),
  tx({ id: 't5', accountId: 'a-check', type: 'transfer', amountCents: -50_000, competenceMonth: '2026-03-01' }),
  tx({ id: 't6', accountId: 'a-card', type: 'preloaded_statement', amountCents: -40_000, competenceMonth: '2026-02-01', invoiceMonth: '2026-02-01' }),
  // An installment still to come.
  tx({ id: 't7', accountId: 'a-card', type: 'expense', amountCents: -25_000, competenceMonth: '2026-06-01', invoiceMonth: '2026-08-01', categoryId: 'c-b' }),
  // A deposit into the box (both legs), and a yield.
  tx({ id: 't8', accountId: 'a-box', type: 'transfer', amountCents: 100_000, competenceMonth: '2026-03-01' }),
  tx({ id: 't9', accountId: 'a-check', type: 'transfer', amountCents: -100_000, competenceMonth: '2026-03-01' }),
  tx({ id: 't10', accountId: 'a-box', type: 'yield', amountCents: 5_000, competenceMonth: '2026-03-01' }),
]

function input(overrides: Partial<YearInput> = {}): YearInput {
  return {
    year: 2026,
    today: '2026-06-15',
    startMonth: '2026-01-01',
    profile: 'clt',
    groups: GROUPS,
    monthValues: [],
    items: [SALARY, RENT_ITEM],
    amounts: [],
    entries: [],
    transactions: TRANSACTIONS,
    accounts: ACCOUNTS,
    categories: [
      { id: 'c-a', name: 'Mercado' },
      { id: 'c-b', name: 'Lazer' },
    ],
    ...overrides,
  }
}

const month = (report: ReturnType<typeof buildYear>, number: number) => report.months[number - 1]!

describe('monthsOfYear', () => {
  it('lists the 12 first days', () => {
    const months = monthsOfYear(2026)
    expect(months).toHaveLength(12)
    expect(months[0]).toBe('2026-01-01')
    expect(months[11]).toBe('2026-12-01')
  })
})

describe('buildYear: month by month', () => {
  const report = buildYear(input())

  it('counts items by their month amount, statements by due month and Dia a dia by what was spent', () => {
    // March: rent + the statement (the payment is not a charge) + daily spending.
    expect(month(report, 3)).toMatchObject({
      state: 'actual',
      incomeCents: INCOME,
      byGroup: { 'g-fixos': RENT, 'g-cartoes': 50_000, 'g-dia': 30_000, 'g-outros': 0 },
      spendingCents: RENT + 50_000 + 30_000,
      savedCents: 100_000,
      leftoverCents: INCOME - (RENT + 50_000 + 30_000) - 100_000,
    })
    // February: a pre-loaded statement is a statement total.
    expect(month(report, 2).byGroup['g-cartoes']).toBe(40_000)
    // January: nothing but rent; the plan's savings target is not "saved" until it is transferred.
    expect(month(report, 1)).toMatchObject({ spendingCents: RENT, savedCents: 0, leftoverCents: INCOME - RENT })
  })

  it('shows plan values for months after the current one', () => {
    const august = month(report, 8)
    expect(august.state).toBe('forecast')
    expect(august.byGroup).toMatchObject({ 'g-fixos': RENT, 'g-cartoes': 25_000, 'g-dia': ENVELOPE })
    expect(august.spendingCents).toBe(RENT + 25_000 + ENVELOPE)
    expect(august.savedCents).toBe(SAVINGS_PLAN)
    expect(august.leftoverCents).toBe(INCOME - august.spendingCents - SAVINGS_PLAN)
  })

  it('treats the current month as actual', () => {
    expect(month(report, 6).state).toBe('actual')
    expect(month(report, 6).byGroup['g-dia']).toBe(0)
  })

  it('leaves out savings and keeps every other active group as a column', () => {
    expect(report.groups.map((g) => g.name)).toEqual(['Fixos', 'Cartões', 'Dia a dia', 'Outros'])
  })

  it('shows a paid line with the amount its transaction moved', () => {
    const paid: MonthEntryInput = {
      id: 'e1', month: '2026-04-01', recurring_item_id: 'i-rent', kind: 'fixed', name: null, amount_cents: null, status: 'done', transaction_id: 't-rent',
    }
    const withPaid = buildYear(
      input({
        entries: [paid],
        transactions: [...TRANSACTIONS, tx({ id: 't-rent', accountId: 'a-check', type: 'expense', amountCents: -210_000, competenceMonth: '2026-04-01', monthEntryId: 'e1' })],
      }),
    )
    expect(month(withPaid, 4).byGroup['g-fixos']).toBe(210_000)
    // A line that moved money is not daily spending.
    expect(month(withPaid, 4).byGroup['g-dia']).toBe(120_000)
  })

  it('uses a month own budget value for the plan figures', () => {
    const own = buildYear(input({ monthValues: [{ month: '2026-08-01', value: { groupId: 'g-dia', value: { type: 'amount', value: 300_000 } } }] }))
    expect(month(own, 8).byGroup['g-dia']).toBe(300_000)
    expect(month(own, 9).byGroup['g-dia']).toBe(ENVELOPE)
  })
})

describe('buildYear: summary in cents', () => {
  const { summary } = buildYear(input())

  it('adds up the year, plan values included for the months to come', () => {
    // Actual: jan 200k, feb 240k, mar 280k, apr 320k, may 200k, jun 200k. Plan: jul 700k, aug 725k, sep–dec 700k each.
    expect(summary.monthsCounted).toBe(12)
    expect(summary.includesForecast).toBe(true)
    expect(summary.incomeCents).toBe(12 * INCOME)
    expect(summary.spendingCents).toBe(1_440_000 + 4_225_000)
    // March deposit + 6 planned months.
    expect(summary.savedCents).toBe(100_000 + 6 * SAVINGS_PLAN)
    expect(summary.leftoverCents).toBe(summary.incomeCents - summary.spendingCents - summary.savedCents)
  })

  it('averages spending over the months counted, half up to the cent', () => {
    expect(summary.averageSpendingCents).toBe(472_083) // 5.665.000 ÷ 12 = 472.083,33
  })

  it('rates savings as saved ÷ income with one decimal', () => {
    expect(summary.savingsRateShare).toBe(1080) // 1.300.000 ÷ 12.000.000 = 10,83% → 10,8%
  })

  it('keeps yields apart: not income, not saved, not spending', () => {
    expect(summary.yieldCents).toBe(5_000)
    expect(summary.incomeCents).toBe(12 * INCOME)
    expect(summary.savedCents).toBe(100_000 + 6 * SAVINGS_PLAN)
  })

  it('sums each group over the year', () => {
    expect(summary.byGroup['g-fixos']).toBe(12 * RENT)
    expect(summary.byGroup['g-cartoes']).toBe(40_000 + 50_000 + 25_000)
    expect(summary.byGroup['g-dia']).toBe(30_000 + 120_000 + 6 * ENVELOPE)
  })

  it('matches the sum of the month rows', () => {
    const report = buildYear(input())
    const sum = (pick: (row: (typeof report.months)[number]) => number) => report.months.reduce((total, row) => total + pick(row), 0)
    expect(summary.spendingCents).toBe(sum((row) => row.spendingCents))
    expect(summary.leftoverCents).toBe(sum((row) => row.leftoverCents))
  })
})

describe('buildYear: months before the household and years in the future', () => {
  it('leaves months before the first month empty and out of every total', () => {
    const report = buildYear(input({ startMonth: '2026-04-01' }))
    expect(report.months.slice(0, 3).map((row) => row.state)).toEqual(['empty', 'empty', 'empty'])
    expect(month(report, 3)).toMatchObject({ incomeCents: 0, spendingCents: 0, savedCents: 0, byGroup: {} })
    expect(report.summary.monthsCounted).toBe(9)
    expect(report.summary.incomeCents).toBe(9 * INCOME)
    // The deposit and the yield of March are before the start.
    expect(report.summary.yieldCents).toBe(0)
    expect(report.summary.savedCents).toBe(6 * SAVINGS_PLAN) // jul–dec planned; apr–jun nothing moved
  })

  it('has no summary without a start month in a past year', () => {
    const report = buildYear(input({ year: 2025, startMonth: '2026-01-01' }))
    expect(report.months.every((row) => row.state === 'empty')).toBe(true)
    expect(report.summary).toMatchObject({ monthsCounted: 0, averageSpendingCents: null, savingsRateShare: null, includesForecast: false })
  })

  it('shows a year to come entirely as plan values, with the statements already committed', () => {
    const report = buildYear(input({ year: 2027, transactions: [tx({ id: 'f1', accountId: 'a-card', type: 'expense', amountCents: -25_000, competenceMonth: '2026-11-01', invoiceMonth: '2027-02-01', categoryId: 'c-a' })] }))
    expect(report.months.every((row) => row.state === 'forecast')).toBe(true)
    expect(month(report, 2).byGroup['g-cartoes']).toBe(25_000)
    expect(report.summary.includesForecast).toBe(true)
  })

  it('a household with no data yet counts only the current month and later', () => {
    const report = buildYear(input({ startMonth: null, items: [], transactions: [] }))
    expect(report.months.filter((row) => row.state !== 'empty')).toHaveLength(7) // jun–dec
  })
})

describe('buildYear: savings rate', () => {
  it('is null with no income, never a division by zero', () => {
    const report = buildYear(input({ items: [], transactions: [], profile: 'clt' }))
    expect(report.summary.incomeCents).toBe(0)
    expect(report.summary.savingsRateShare).toBeNull()
  })

  it('is 0,0% with income and nothing saved in a past year', () => {
    const past = buildYear(input({ year: 2026, today: '2027-02-10', transactions: [] }))
    expect(past.summary.includesForecast).toBe(false)
    expect(past.summary.savedCents).toBe(0)
    expect(past.summary.savingsRateShare).toBe(0)
  })
})

describe('buildYear: exclusions', () => {
  it('never counts statement payments, transfers or adjustments as spending', () => {
    const report = buildYear(
      input({
        items: [SALARY],
        transactions: [
          tx({ id: 'x1', accountId: 'a-check', type: 'transfer', amountCents: -80_000, competenceMonth: '2026-02-01' }),
          tx({ id: 'x2', accountId: 'a-check', type: 'adjustment', amountCents: -90_000, competenceMonth: '2026-02-01' }),
          tx({ id: 'x3', accountId: 'a-card', type: 'transfer', amountCents: 80_000, competenceMonth: '2026-02-01', invoiceMonth: '2026-02-01' }),
        ],
      }),
    )
    expect(month(report, 2).spendingCents).toBe(0)
    expect(report.categories).toEqual([])
  })

  it('keeps business costs out of personal spending, in the company section only', () => {
    const revenue = item({ id: 'i-rev', kind: 'business_revenue', name: 'Faturamento', default_amount_cents: 800_000 })
    const cost = item({ id: 'i-cost', kind: 'business_cost', name: 'Imposto', default_amount_cents: 300_000 })
    const report = buildYear(input({ profile: 'cnpj', items: [revenue, cost, RENT_ITEM], transactions: [] }))
    expect(month(report, 1).incomeCents).toBe(500_000) // the net profit
    expect(month(report, 1).spendingCents).toBe(RENT)
    expect(report.business?.months[0]).toEqual({ revenueCents: 800_000, costsCents: 300_000, profitCents: 500_000 })
  })

  it('counts the owner salary once: as a cost of the company and as income of the person', () => {
    const revenue = item({ id: 'i-rev', kind: 'business_revenue', name: 'Faturamento', default_amount_cents: 800_000 })
    const prolabore = item({ id: 'i-pro', kind: 'business_cost', name: 'Pró-labore', default_amount_cents: 300_000, is_owner_salary: true })
    const report = buildYear(input({ profile: 'cnpj', items: [revenue, prolabore], transactions: [] }))
    expect(month(report, 1).incomeCents).toBe(800_000 - 300_000 + 300_000)
    expect(report.business?.months[0]?.costsCents).toBe(300_000)
  })

  it('leaves the CNPJ out for a salary-only household, unless money moved through the Conta PJ', () => {
    const revenue = item({ id: 'i-rev', kind: 'business_revenue', name: 'Faturamento', default_amount_cents: 800_000 })
    const accounts: YearInput['accounts'] = [...ACCOUNTS, { id: 'a-pj', type: 'business', name: 'Conta PJ' }]
    const idle = buildYear(input({ profile: 'clt', items: [SALARY, revenue], accounts, transactions: [] }))
    expect(month(idle, 1).incomeCents).toBe(INCOME)
    const moved = buildYear(
      input({
        profile: 'clt',
        items: [SALARY, revenue],
        accounts,
        transactions: [tx({ id: 'pj1', accountId: 'a-pj', type: 'income', amountCents: 800_000, competenceMonth: '2026-02-01' })],
      }),
    )
    expect(month(moved, 1).incomeCents).toBe(INCOME)
    expect(month(moved, 2).incomeCents).toBe(INCOME + 800_000)
  })
})

describe('buildYear: company section', () => {
  const revenue = item({ id: 'i-rev', kind: 'business_revenue', name: 'Faturamento', default_amount_cents: 800_000 })

  it.each([
    ['cnpj', true],
    ['both', true],
    ['clt', false],
    [null, false],
  ] as const)('profile %s has the section: %s', (profile, shown) => {
    const report = buildYear(input({ profile, items: [SALARY, revenue], transactions: [] }))
    expect(report.business !== null).toBe(shown)
  })

  it('totals revenue, costs and profit over the months counted', () => {
    const cost = item({ id: 'i-cost', kind: 'business_cost', name: 'Imposto', default_amount_cents: 100_000 })
    const report = buildYear(input({ profile: 'both', startMonth: '2026-07-01', items: [revenue, cost], transactions: [] }))
    // The current month always counts, so the counted months are jun–dec.
    expect(report.business).toMatchObject({ revenueCents: 7 * 800_000, costsCents: 7 * 100_000, profitCents: 7 * 700_000 })
    expect(report.business?.months[0]).toEqual({ revenueCents: 0, costsCents: 0, profitCents: 0 })
  })
})

describe('buildYear: where the year went', () => {
  it('ranks categories of daily spending and card purchases, each installment in its statement month', () => {
    const { categories } = buildYear(input())
    // c-b: 120.000 daily + 25.000 installment; c-a: 30.000 daily + 50.000 card. Pre-loaded and payments are left out.
    expect(categories).toEqual([
      { categoryId: 'c-b', cents: 145_000 },
      { categoryId: 'c-a', cents: 80_000 },
    ])
  })

  it('counts a December purchase on a January statement in the year of the statement', () => {
    const early = tx({ id: 'e1', accountId: 'a-card', type: 'expense', amountCents: -10_000, competenceMonth: '2025-12-01', invoiceMonth: '2026-01-01', categoryId: 'c-a' })
    const inYear = buildYear(input({ transactions: [early] }))
    expect(inYear.categories).toEqual([{ categoryId: 'c-a', cents: 10_000 }])
    expect(month(inYear, 1).byGroup['g-cartoes']).toBe(10_000)
    expect(buildYear(input({ year: 2025, transactions: [early] })).categories).toEqual([])
  })

  it('groups past the top 6 into one bucket and keeps "Outros" named', () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, index) =>
      tx({ id: `m${id}`, accountId: 'a-check', type: 'expense', amountCents: -(10_000 - index * 100), competenceMonth: '2026-02-01', categoryId: `c-${id}` }),
    )
    const outros = tx({ id: 'mo', accountId: 'a-check', type: 'expense', amountCents: -100, competenceMonth: '2026-02-01', categoryId: 'c-outros' })
    const report = buildYear(
      input({
        transactions: [...many, outros],
        categories: [{ id: 'c-outros', name: 'Outros' }],
        neverGrouped: new Set(['c-outros']),
      }),
    )
    const rest = report.categories.at(-1)!
    expect(rest.categoryId).toBeNull()
    expect('grouped' in rest && rest.grouped.map((slice) => slice.categoryId)).toEqual(['c-f', 'c-g', 'c-h'])
    expect(report.categories.some((slice) => slice.categoryId === 'c-outros')).toBe(true)
    expect(report.categories).toHaveLength(7)
  })
})

describe('buildYear: cards', () => {
  it('totals each statement by due month, payments left out, null where nothing is recorded', () => {
    const [card] = buildYear(input()).cards
    expect(card).toMatchObject({ id: 'a-card', name: 'Cartão A', color: 'blue' })
    expect(card!.months[0]).toBeNull()
    expect(card!.months[1]).toBe(40_000)
    expect(card!.months[2]).toBe(50_000)
    expect(card!.months[7]).toBe(25_000)
    expect(card!.totalCents).toBe(115_000)
  })

  it('uses the color of the card and drops a card with nothing in the year', () => {
    const accounts: YearInput['accounts'] = [
      ...ACCOUNTS,
      { id: 'a-card2', type: 'card', name: 'Cartão B', color: 'purple' },
      { id: 'a-card3', type: 'card', name: 'Cartão C' },
    ]
    const transactions = [
      ...TRANSACTIONS,
      tx({ id: 'k1', accountId: 'a-card2', type: 'expense', amountCents: -9_000, competenceMonth: '2026-05-01', invoiceMonth: '2026-06-01', categoryId: 'c-a' }),
    ]
    const { cards } = buildYear(input({ accounts, transactions }))
    expect(cards.map((card) => [card.name, card.color])).toEqual([
      ['Cartão A', 'blue'],
      ['Cartão B', 'purple'],
    ])
  })
})

describe('selectableYears', () => {
  it('goes from the first year with data to next year', () => {
    expect(selectableYears('2024-03-01', '2026-06-15')).toEqual({ first: 2024, last: 2027 })
  })
  it('is the current year and the next one without data', () => {
    expect(selectableYears(null, '2026-06-15')).toEqual({ first: 2026, last: 2027 })
  })
  it('never starts after the current year', () => {
    expect(selectableYears('2028-01-01', '2026-06-15')).toEqual({ first: 2026, last: 2027 })
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))
vi.mock('./transactions.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./transactions.ts')>()),
  localDate: () => '2026-06-15',
}))

const { getYear } = await import('./year.ts')

const HOUSEHOLD = 'h-1'
const base = { household_id: HOUSEHOLD }

function seedHousehold(profile: string | null = 'clt') {
  const { seed } = db.fake
  seed('households', [{ id: HOUSEHOLD, income_profile: profile }])
  seed('accounts', [
    { ...base, id: 'a-check', type: 'checking', name: 'Conta corrente', archived: false, opening_balance_cents: 0 },
    { ...base, id: 'a-card', type: 'card', name: 'Cartão A', archived: false, opening_balance_cents: 0, closing_day: 5, due_day: 12 },
    { ...base, id: 'a-old', type: 'card', name: 'Cartão antigo', archived: true, opening_balance_cents: 0, closing_day: 5, due_day: 12 },
  ])
  seed('budget_groups', [
    { ...base, id: 'g-fixos', name: 'Fixos', kind: 'items', default_type: 'percent', default_value: 0, sort: 1, archived: false },
    { ...base, id: 'g-cartoes', name: 'Cartões', kind: 'cards', default_type: 'percent', default_value: 0, sort: 2, archived: false },
    { ...base, id: 'g-dia', name: 'Dia a dia', kind: 'daily', default_type: 'amount', default_value: 500_000, sort: 3, archived: false },
    { ...base, id: 'g-poup', name: 'Poupança', kind: 'savings', default_type: 'percent', default_value: 2000, sort: 4, archived: false },
  ])
  seed('recurring_items', [
    { ...base, id: 'i-salary', kind: 'personal_income', name: 'Salário', default_amount_cents: 1_000_000, start_month: '2026-01-01', end_month: null, is_owner_salary: false, is_salary: true, category_id: null, amount_type: 'fixed' },
    // Ended before the year: left out.
    { ...base, id: 'i-ended', kind: 'fixed', name: 'Antigo', default_amount_cents: 9_999, start_month: '2024-01-01', end_month: '2025-12-01', is_owner_salary: false, category_id: null, amount_type: 'fixed' },
  ])
}

const calls = (table: string) => db.fake.calls.filter((call) => call.table === table && call.op === 'select')

beforeEach(() => {
  db.fake = createFakeSupabase()
})

describe('getYear', () => {
  it('reads the whole year with one range query per table, never one per month', async () => {
    seedHousehold()
    db.fake.seed('transactions', [
      { ...base, account_id: 'a-check', type: 'expense', amount_cents: -30_000, date: '2026-03-10', competence_month: '2026-03-01', category_id: 'c-a', month_entry_id: null, invoice_month: null },
    ])
    const report = await getYear(2026)

    expect(report.months).toHaveLength(12)
    // The plan, its changes, month entries and budget values: each read once for the year.
    // (The first month with data is looked up by a separate, tiny query per table.)
    for (const table of ['recurring_items', 'recurring_amounts', 'month_entries', 'budget_month_values']) {
      expect(calls(table).filter((call) => call.filters.length > 0)).toHaveLength(1)
      expect(calls(table).length).toBeLessThanOrEqual(2)
    }
    expect(calls('budget_groups')).toHaveLength(1)
    // Transactions: dated in the year, and on a statement due in it. Nothing else.
    const ranged = calls('transactions').filter((call) => call.filters.length > 0)
    expect(ranged).toHaveLength(2)
    const filters = ranged.flatMap((call) => call.filters)
    expect(filters).toContain('competence_month>=2026-01-01')
    expect(filters).toContain('competence_month<=2026-12-01')
    expect(filters).toContain('invoice_month>=2026-01-01')
    expect(filters).toContain('invoice_month<=2026-12-01')
  })

  it('builds the report from what it read', async () => {
    seedHousehold()
    db.fake.seed('transactions', [
      { ...base, account_id: 'a-check', type: 'expense', amount_cents: -30_000, date: '2026-03-10', competence_month: '2026-03-01', category_id: 'c-a', month_entry_id: null, invoice_month: null },
      // A December purchase on a January statement is found through the statement query.
      { ...base, account_id: 'a-card', type: 'expense', amount_cents: -10_000, date: '2025-12-20', competence_month: '2025-12-01', category_id: 'c-a', month_entry_id: null, invoice_month: '2026-01-01' },
      // On an archived card: kept.
      { ...base, account_id: 'a-old', type: 'expense', amount_cents: -5_000, date: '2026-02-10', competence_month: '2026-02-01', category_id: 'c-a', month_entry_id: null, invoice_month: '2026-03-01' },
    ])
    db.fake.seed('categories', [{ ...base, id: 'c-a', name: 'Mercado', archived: false }])
    const report = await getYear(2026)

    expect(report.summary.incomeCents).toBe(12 * 1_000_000)
    expect(report.months[2]!.byGroup['g-dia']).toBe(30_000)
    expect(report.months[0]!.byGroup['g-cartoes']).toBe(10_000)
    expect(report.categories).toEqual([{ categoryId: 'c-a', cents: 45_000 }])
    expect(report.categoryNames['c-a']).toBe('Mercado')
    expect(report.cards.map((card) => card.name)).toEqual(['Cartão A', 'Cartão antigo'])
    // The ended item starts in 2024, so the household does too.
    expect(report.years).toEqual({ first: 2024, last: 2027 })
    expect(report.business).toBeNull()
  })

  it('does not count a transaction twice when it is both dated in the year and on a statement of it', async () => {
    seedHousehold()
    db.fake.seed('transactions', [
      { ...base, account_id: 'a-card', type: 'expense', amount_cents: -10_000, date: '2026-02-10', competence_month: '2026-02-01', category_id: 'c-a', month_entry_id: null, invoice_month: '2026-03-01' },
    ])
    const report = await getYear(2026)
    expect(report.months[2]!.byGroup['g-cartoes']).toBe(10_000)
    expect(report.categories).toEqual([{ categoryId: 'c-a', cents: 10_000 }])
  })

  it('reads every page when a year has more than 1000 transactions', async () => {
    seedHousehold()
    const rows = Array.from({ length: 1_050 }, (_, index) => ({
      ...base,
      id: `t-${String(index).padStart(5, '0')}`,
      account_id: 'a-check',
      type: 'expense',
      amount_cents: -100,
      date: '2026-03-10',
      competence_month: '2026-03-01',
      category_id: 'c-a',
      month_entry_id: null,
      invoice_month: null,
    }))
    db.fake.seed('transactions', rows)
    const report = await getYear(2026)
    expect(report.months[2]!.byGroup['g-dia']).toBe(1_050 * 100)
  })

  it('shows the company section for a household with a CNPJ', async () => {
    seedHousehold('cnpj')
    db.fake.seed('recurring_items', [
      { ...base, id: 'i-rev', kind: 'business_revenue', name: 'Faturamento', default_amount_cents: 800_000, start_month: '2026-01-01', end_month: null, is_owner_salary: false, category_id: null, amount_type: 'fixed' },
    ])
    const report = await getYear(2026)
    expect(report.business?.months[0]?.revenueCents).toBe(800_000)
  })

  it('rejects a year that is not four digits', async () => {
    await expect(getYear(26)).rejects.toThrow('Invalid year')
  })

  it('reports a failed read', async () => {
    seedHousehold()
    db.fake.failNext('boom', { table: 'budget_month_values' })
    await expect(getYear(2026)).rejects.toThrow('Failed to load the budget of the year: boom')
  })
})

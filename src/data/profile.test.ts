import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as ReturnType<typeof import('../test/fakeSupabase.ts').createFakeSupabase> }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { getIncomeProfile, saveIncomeProfile, isBusinessHidden } = await import('./profile.ts')
const { getMonth } = await import('./monthEntries.ts')

// Fake values only.
const HOUSEHOLD = 'home'
const MONTH = '2026-12-01'
const accounts = () => db.fake.tables.accounts ?? []
const profileIs = (income_profile: string | null) => db.fake.seed('households', [{ id: HOUSEHOLD, income_profile }])
const businessAccount = { id: 'biz', household_id: HOUSEHOLD, type: 'business', name: 'Conta PJ', opening_balance_cents: 0, archived: false }

beforeEach(() => {
  db.fake = createFakeSupabase({ accounts: { archived: false } })
})

describe('saveIncomeProfile', () => {
  it.each(['cnpj', 'both'] as const)('switching to %s creates the Conta PJ when missing', async (profile) => {
    profileIs('clt')
    await expect(saveIncomeProfile(HOUSEHOLD, profile)).resolves.toEqual({ createdBusinessAccount: true })
    expect(accounts()).toEqual([expect.objectContaining({ type: 'business', name: 'Conta PJ', opening_balance_cents: 0 })])
    expect(await getIncomeProfile()).toBe(profile)
  })

  it('keeps the Conta PJ that exists', async () => {
    profileIs('clt')
    db.fake.seed('accounts', [businessAccount])
    await expect(saveIncomeProfile(HOUSEHOLD, 'cnpj')).resolves.toEqual({ createdBusinessAccount: false })
    expect(accounts()).toHaveLength(1)
  })

  it('switching to salary only creates and deletes nothing', async () => {
    profileIs('cnpj')
    db.fake.seed('accounts', [businessAccount])
    db.fake.seed('recurring_items', [{ id: 'r1', kind: 'business_revenue' }])
    await saveIncomeProfile(HOUSEHOLD, 'clt')
    expect(await getIncomeProfile()).toBe('clt')
    expect(accounts()).toHaveLength(1)
    expect(db.fake.tables.recurring_items).toHaveLength(1)
    expect(db.fake.calls.filter((call) => call.op === 'delete')).toEqual([])
  })
})

describe('what a salary-only profile hides', () => {
  const item = (id: string, kind: string, cents: number, extra: object = {}) => ({
    id,
    household_id: HOUSEHOLD,
    kind,
    name: id,
    default_amount_cents: cents,
    start_month: '2026-01-01',
    end_month: null,
    is_owner_salary: false,
    ...extra,
  })
  const seed = (profile: string | null) => {
    profileIs(profile)
    db.fake.seed('accounts', [businessAccount])
    db.fake.seed('recurring_items', [
      item('Faturamento', 'business_revenue', 1_000_000),
      item('Contador', 'business_cost', 100_000),
      item('Salário', 'personal_income', 500_000, { is_salary: true }),
      item('Aluguel', 'fixed', 100_000),
      item('Item 10%', 'other_outflow', 0, { amount_type: 'percent', percent: 1000, base: 'personal_income' }),
    ])
  }

  it('leaves the CNPJ items out of the month and of the percent bases', async () => {
    seed('clt')
    const items = await getMonth(MONTH)
    expect(items.map((i) => i.name)).toEqual(['Salário', 'Aluguel', 'Item 10%'])
    // 10% of the salary alone.
    expect(items.find((i) => i.name === 'Item 10%')?.amountCents).toBe(50_000)
  })

  it('brings them back when the profile does', async () => {
    seed('both')
    const items = await getMonth(MONTH)
    expect(items).toHaveLength(5)
    expect(items.find((i) => i.name === 'Item 10%')?.amountCents).toBe(140_000)
  })

  it('keeps a month where money already moved through the Conta PJ', async () => {
    seed('clt')
    db.fake.seed('transactions', [{ account_id: 'biz', competence_month: MONTH, type: 'income' }])
    expect(await isBusinessHidden(MONTH)).toBe(false)
    expect(await isBusinessHidden('2027-01-01')).toBe(true)
  })

  it('an adjustment of the balance alone is not a movement', async () => {
    seed('clt')
    db.fake.seed('transactions', [{ account_id: 'biz', competence_month: MONTH, type: 'adjustment' }])
    expect(await isBusinessHidden(MONTH)).toBe(true)
  })

  it('hides nothing from a household never asked', async () => {
    seed(null)
    expect(await isBusinessHidden(MONTH)).toBe(false)
  })
})

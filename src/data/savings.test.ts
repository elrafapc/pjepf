import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { getSavingsData } = await import('./savings.ts')

// Fake values only, in cents.
const base = { household_id: 'h-1' }
const tx = (id: string, extra: Record<string, unknown>) => ({
  ...base,
  id,
  account_id: 'a-check',
  date: '2026-06-10',
  competence_month: '2026-06-01',
  amount_cents: -10_000,
  type: 'expense',
  category_id: 'c-fun',
  description: null,
  invoice_month: null,
  month_entry_id: null,
  ...extra,
})

beforeEach(() => {
  db.fake = createFakeSupabase()
  const { seed } = db.fake
  seed('accounts', [
    { ...base, id: 'a-check', type: 'checking', name: 'Conta corrente', archived: false, opening_balance_cents: 0 },
    { ...base, id: 'a-card', type: 'card', name: 'Cartão A', archived: false, opening_balance_cents: 0, closing_day: 5, due_day: 12 },
    { ...base, id: 'a-old', type: 'card', name: 'Cartão antigo', archived: true, opening_balance_cents: 0, closing_day: 5, due_day: 12 },
  ])
  seed('categories', [
    { ...base, id: 'c-fun', name: 'Lazer', icon: null, archived: false, necessity: 'superfluous' },
    { ...base, id: 'c-food', name: 'Mercado', icon: null, archived: false, necessity: 'essential' },
  ])
  seed('month_settings', [
    { ...base, month: '2026-05-01', closed_at: '2026-06-01T00:00:00Z' },
    { ...base, month: '2026-04-01', closed_at: '2026-05-01T00:00:00Z' },
    { ...base, month: '2026-03-01', closed_at: null },
  ])
})

describe('getSavingsData', () => {
  it('reads the month and the closed months behind the average, expenses only, archived cards included', async () => {
    db.fake.seed('transactions', [
      tx('t1', {}),
      tx('t2', { competence_month: '2026-05-01', amount_cents: -20_000, date: '2026-05-10' }),
      tx('t3', { competence_month: '2026-03-01', amount_cents: -99_000, date: '2026-03-10' }), // not closed: not read
      tx('t4', { account_id: 'a-old', competence_month: '2026-05-01', invoice_month: '2026-06-01', amount_cents: -5_000, category_id: 'c-food' }),
      tx('t5', { type: 'transfer', amount_cents: -50_000 }),
    ])
    const { report, lines } = await getSavingsData('2026-06-01')
    expect(report.averagedMonths).toEqual(['2026-05-01', '2026-04-01'])
    expect(report.superfluous.cents).toBe(10_000)
    expect(report.essential.cents).toBe(5_000)
    expect(report.superfluousCategories[0]).toMatchObject({ categoryId: 'c-fun', averageCents: 10_000, variationCents: 0 })
    expect(lines.map((line) => line.id).sort()).toEqual(['t1', 't2', 't4'])
  })

  it('reports a failed read', async () => {
    db.fake.failNext('boom')
    await expect(getSavingsData('2026-06-01')).rejects.toThrow('boom')
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PERCENTAGES, type Percentages } from '../domain/budget.ts'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const {
  getBudgetMonth,
  getDefaultPercentages,
  getMonthEnvelopeOverride,
  getMonthPercentages,
  resetMonthPercentages,
  saveDefaultPercentages,
  saveMonthPercentages,
} = await import('./budget.ts')

// Fake values only.
const HOUSEHOLD = 'household-1'
const MONTH = '2026-12-01'
const CUSTOM: Percentages = { fixed: 3000, cards: 2000, daily: 2000, contributions: 500, savings: 2250, other: 250 }

beforeEach(() => {
  db.fake = createFakeSupabase({
    transactions: {
      category_id: null,
      description: null,
      transfer_group: null,
      month_entry_id: null,
      invoice_month: null,
      purchase_group: null,
    },
  })
})

describe('budget percentages', () => {
  it('fall back to the built-in defaults', async () => {
    expect(await getMonthPercentages(MONTH)).toEqual({ percentages: DEFAULT_PERCENTAGES, source: 'default' })
    expect(await getDefaultPercentages()).toEqual({ percentages: DEFAULT_PERCENTAGES, source: 'default' })
  })

  it('saves the household default as six rows in percent and reads it back in basis points', async () => {
    await saveDefaultPercentages(HOUSEHOLD, CUSTOM)
    expect(db.fake.tables.budget_percentages).toHaveLength(6)
    expect(db.fake.tables.budget_percentages).toContainEqual(
      expect.objectContaining({ household_id: HOUSEHOLD, month: null, budget_group: 'savings', percent: 22.5 }),
    )
    expect(await getDefaultPercentages()).toEqual({ percentages: CUSTOM, source: 'global' })
    expect(await getMonthPercentages(MONTH)).toEqual({ percentages: CUSTOM, source: 'global' })

    // Saving again replaces the rows instead of adding more.
    await saveDefaultPercentages(HOUSEHOLD, DEFAULT_PERCENTAGES)
    expect(db.fake.tables.budget_percentages).toHaveLength(6)
    expect(db.fake.calls.filter((call) => call.op === 'upsert')).toHaveLength(2)
  })

  it('a monthly override changes that month only and can be reset', async () => {
    await saveMonthPercentages(HOUSEHOLD, MONTH, CUSTOM)
    expect(await getMonthPercentages(MONTH)).toEqual({ percentages: CUSTOM, source: 'month' })
    expect(await getMonthPercentages('2026-11-01')).toEqual({ percentages: DEFAULT_PERCENTAGES, source: 'default' })
    expect(await getMonthPercentages('2027-01-01')).toEqual({ percentages: DEFAULT_PERCENTAGES, source: 'default' })

    await resetMonthPercentages(MONTH)
    expect(await getMonthPercentages(MONTH)).toEqual({ percentages: DEFAULT_PERCENTAGES, source: 'default' })
  })

  it('refuses percentages that do not add up to 100% without calling the database', async () => {
    await expect(saveMonthPercentages(HOUSEHOLD, MONTH, { ...CUSTOM, other: 300 })).rejects.toThrow('add up to 100%')
    await expect(saveDefaultPercentages(HOUSEHOLD, { ...CUSTOM, other: 200 })).rejects.toThrow('add up to 100%')
    expect(db.fake.calls).toHaveLength(0)
  })

  it('throws on error', async () => {
    db.fake.failNext('boom', { table: 'budget_percentages', op: 'upsert' })
    await expect(saveDefaultPercentages(HOUSEHOLD, CUSTOM)).rejects.toThrow('Failed to save budget percentages: boom')
  })
})

describe('getMonthEnvelopeOverride', () => {
  it('is null without month settings or without an envelope of its own', async () => {
    expect(await getMonthEnvelopeOverride(MONTH)).toBeNull()
    db.fake.seed('month_settings', [{ household_id: HOUSEHOLD, month: MONTH, envelope_cents: null }])
    expect(await getMonthEnvelopeOverride(MONTH)).toBeNull()
  })

  it('returns the month envelope', async () => {
    db.fake.seed('month_settings', [{ household_id: HOUSEHOLD, month: MONTH, envelope_cents: 400_000 }])
    expect(await getMonthEnvelopeOverride(MONTH)).toBe(400_000)
  })
})

describe('getBudgetMonth', () => {
  const account = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
    id,
    household_id: HOUSEHOLD,
    type,
    name: id,
    bank: null,
    opening_balance_cents: 0,
    opening_date: '2026-01-01',
    goal_cents: null,
    closing_day: null,
    due_day: null,
    archived: false,
    ...extra,
  })
  const tx = (values: Record<string, unknown>) => ({
    household_id: HOUSEHOLD,
    date: '2026-12-05',
    competence_month: MONTH,
    type: 'expense',
    ...values,
  })

  it('reads balance, daily spending, savings deposits and card statements of the month', async () => {
    db.fake.seed('accounts', [
      account('checking-1', 'checking', { opening_balance_cents: 500_000 }),
      account('box-1', 'savings'),
      account('card-1', 'card', { closing_day: 5, due_day: 12 }),
      account('card-old', 'card', { closing_day: 5, due_day: 12, archived: true }),
    ])
    db.fake.seed('transactions', [
      tx({ account_id: 'checking-1', amount_cents: -30_000, category_id: 'cat-1' }),
      tx({ account_id: 'checking-1', amount_cents: -100_000, month_entry_id: 'entry-1' }),
      tx({ account_id: 'checking-1', amount_cents: -50_000, type: 'transfer', transfer_group: 'g1' }),
      tx({ account_id: 'box-1', amount_cents: 50_000, type: 'transfer', transfer_group: 'g1' }),
      tx({ account_id: 'checking-1', amount_cents: -20_000, category_id: 'cat-1', date: '2026-11-20', competence_month: '2026-11-01' }),
      tx({ account_id: 'card-1', amount_cents: -80_000, category_id: 'cat-1', invoice_month: MONTH, date: '2026-11-10', competence_month: '2026-11-01' }),
      tx({ account_id: 'card-old', amount_cents: -70_000, category_id: 'cat-1', invoice_month: MONTH, date: '2026-11-10', competence_month: '2026-11-01' }),
    ])
    db.fake.seed('month_settings', [{ household_id: HOUSEHOLD, month: MONTH, envelope_cents: 300_000 }])

    expect(await getBudgetMonth(MONTH, 600_000)).toEqual({
      percentages: DEFAULT_PERCENTAGES,
      source: 'default',
      envelopeCents: 300_000,
      // 5,000 − 300 − 1,000 − 500 − 200 (November daily still counts in the balance)
      checkingBalanceCents: 300_000,
      dailySpentCents: 30_000,
      savingsTransferredCents: 50_000,
      cards: { totalCents: 80_000, paidCents: 0, remainingCents: 80_000 },
    })
  })

  it('works without accounts: no balance and nothing spent', async () => {
    expect(await getBudgetMonth(MONTH, 600_000)).toMatchObject({
      envelopeCents: 600_000,
      checkingBalanceCents: null,
      dailySpentCents: 0,
      savingsTransferredCents: 0,
      cards: { totalCents: 0, paidCents: 0, remainingCents: 0 },
    })
  })
})

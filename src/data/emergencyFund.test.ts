import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { getEmergencyFund, markSuggestionSeen, onSuggestionSeen, saveCoverage, syncEmergencyFund, withFollowedGoal } =
  await import('./emergencyFund.ts')
const { listAccounts } = await import('./accounts.ts')
const { listBoxesDueForYield, listLastYieldDates } = await import('./yields.ts')

// Fake values only.
const HOUSEHOLD = 'home'
const TODAY = '2026-12-01'

const account = (id: string, type: string, extra: object = {}) => ({ id, household_id: HOUSEHOLD, type, name: id, opening_balance_cents: 0, ...extra })
const tx = (account_id: string, month: string, amount_cents: number, extra: object = {}) => ({
  household_id: HOUSEHOLD,
  account_id,
  date: month.replace(/01$/, '10'),
  competence_month: month,
  amount_cents,
  type: 'expense',
  category_id: null,
  month_entry_id: null,
  invoice_month: null,
  ...extra,
})
const closed = (...months: string[]) =>
  db.fake.seed('month_settings', months.map((month) => ({ household_id: HOUSEHOLD, month, closed_at: '2026-12-01T00:00:00Z' })))

beforeEach(() => {
  db.fake = createFakeSupabase({ accounts: { archived: false, goal_cents: null, closing_day: null, due_day: null } })
  db.fake.seed('households', [{ id: HOUSEHOLD, income_profile: 'clt', emergency_fund_months: null }])
  db.fake.seed('accounts', [
    account('checking', 'checking'),
    account('pj', 'business'),
    account('old-card', 'card', { archived: true, closing_day: 5, due_day: 12 }),
  ])
})

describe('getEmergencyFund', () => {
  it('takes the median of the closed months, archived cards included, and only of personal spending', async () => {
    closed('2026-10-01', '2026-11-01')
    db.fake.seed('month_settings', [{ household_id: HOUSEHOLD, month: '2026-09-01', closed_at: null }])
    db.fake.seed('month_entries', [
      { id: 'rent', month: '2026-10-01', kind: 'fixed' },
      { id: 'tax', month: '2026-10-01', kind: 'business_cost' },
    ])
    db.fake.seed('transactions', [
      tx('checking', '2026-09-01', -900_000, { category_id: 'food' }), // not closed
      tx('checking', '2026-10-01', -100_000, { month_entry_id: 'rent' }),
      tx('pj', '2026-10-01', -50_000, { month_entry_id: 'tax' }),
      tx('checking', '2026-10-01', -70_000, { type: 'transfer' }),
      tx('old-card', '2026-09-01', -20_000, { category_id: 'food', invoice_month: '2026-10-01' }),
      tx('old-card', '2026-10-01', 20_000, { type: 'transfer', invoice_month: '2026-10-01' }),
      tx('checking', '2026-11-01', -200_000, { category_id: 'food' }),
    ])
    // October 120.000, November 200.000
    expect(await getEmergencyFund(TODAY)).toEqual({
      profile: 'clt',
      coverage: null,
      lastNotified: null,
      cost: { cents: 160_000, months: 2 },
      pastCost: { cents: 0, months: 0 },
    })
  })

  it("uses the current month's plan when no month is closed", async () => {
    db.fake.seed('budget_groups', [
      { id: 'fixed', name: 'Fixos', kind: 'items', default_type: 'amount', default_value: 300_000, sort: 1, archived: false },
      { id: 'daily', name: 'Dia a dia', kind: 'daily', default_type: 'amount', default_value: 100_000, sort: 2, archived: false },
      { id: 'savings', name: 'Poupança', kind: 'savings', default_type: 'amount', default_value: 80_000, sort: 3, archived: false },
    ])
    expect((await getEmergencyFund(TODAY)).cost).toEqual({ cents: 400_000, months: 0 })
  })

  it('reports database errors', async () => {
    db.fake.failNext('boom', { table: 'month_settings' })
    await expect(getEmergencyFund(TODAY)).rejects.toThrow('Failed to load the closed months: boom')
  })
})

describe('saveCoverage', () => {
  it('stores the choice per household and reads it back', async () => {
    await saveCoverage(HOUSEHOLD, 3)
    expect((await getEmergencyFund(TODAY)).coverage).toBe(3)
    await expect(saveCoverage(HOUSEHOLD, 4 as never)).rejects.toThrow('Invalid coverage: 4')
  })
})

describe('syncEmergencyFund', () => {
  const NOW = new Date('2026-12-14T12:00:00Z')
  /** August R$ 1.000, November R$ 2.000, both closed; CLT covers 6 months. */
  function history() {
    closed('2026-08-01', '2026-11-01')
    db.fake.seed('transactions', [
      tx('checking', '2026-08-01', -100_000, { category_id: 'food' }),
      tx('checking', '2026-11-01', -200_000, { category_id: 'food' }),
    ])
  }
  const reserve = (extra: object) =>
    db.fake.seed('accounts', [account('reserve', 'savings', { is_emergency_fund: true, goal_cents: 100_000, ...extra })])
  const household = () => db.fake.tables.households![0]!
  const goal = () => db.fake.tables.accounts!.find((row) => row.id === 'reserve')!.goal_cents

  it('rewrites the goal of a reserve that follows, and remembers the first suggestion', async () => {
    history()
    reserve({ follow_suggestion: true })
    const state = await syncEmergencyFund(TODAY, NOW)
    expect(state).toMatchObject({ suggestionCents: 900_000, months: 6, goalUpdated: true, pastCost: { cents: 100_000, months: 1 } })
    expect(goal()).toBe(900_000)
    expect(household()).toMatchObject({ last_notified_suggestion: 900_000, last_notified_at: NOW.toISOString(), last_notified_months: 6 })
    expect((await syncEmergencyFund(TODAY, NOW)).goalUpdated).toBe(false)
  })

  it('leaves a goal that does not follow, and what was seen before', async () => {
    history()
    reserve({})
    Object.assign(household(), { last_notified_suggestion: 500_000, last_notified_at: '2026-10-01T00:00:00Z' })
    const state = await syncEmergencyFund(TODAY, NOW)
    expect(state).toMatchObject({ goalUpdated: false, lastNotified: { suggestionCents: 500_000, months: null } })
    expect(goal()).toBe(100_000)
    expect(household().last_notified_suggestion).toBe(500_000)
  })

  it('keeps the goal and remembers nothing without a suggestion', async () => {
    reserve({ follow_suggestion: true })
    expect((await syncEmergencyFund(TODAY, NOW)).suggestionCents).toBe(0)
    expect(goal()).toBe(100_000)
    expect(household().last_notified_suggestion).toBeUndefined()
  })

  it('reads nothing for the screens unless a box follows', async () => {
    reserve({})
    const accounts = await listAccounts()
    const before = db.fake.calls.length
    expect(await withFollowedGoal(accounts)).toBe(accounts)
    expect(db.fake.calls.length).toBe(before)
  })

  it('marking it as seen saves it and tells who listens', async () => {
    const listener = vi.fn()
    const stop = onSuggestionSeen(listener)
    await markSuggestionSeen(HOUSEHOLD, 700_000, 12, NOW)
    expect(household()).toMatchObject({ last_notified_suggestion: 700_000, last_notified_months: 12 })
    expect(listener).toHaveBeenCalledOnce()
    stop()
    await markSuggestionSeen(HOUSEHOLD, 0, 12, NOW)
    expect(household().last_notified_suggestion).toBe(700_000)
  })
})

describe('listBoxesDueForYield', () => {
  it('lists the boxes without a yield in 7 days, but not one that "não rende"', async () => {
    db.fake.seed('accounts', [account('a', 'savings'), account('b', 'savings'), account('c', 'savings', { no_yield: true })])
    db.fake.seed('transactions', [
      tx('a', '2026-12-01', 500, { type: 'yield', date: '2026-12-10' }),
      tx('b', '2026-12-01', 500, { type: 'yield', date: '2026-12-01' }),
    ])
    expect((await listBoxesDueForYield('2026-12-14')).map((box) => box.id)).toEqual(['b'])
    expect(Object.fromEntries(await listLastYieldDates())).toEqual({ a: '2026-12-10', b: '2026-12-01' })
  })
})

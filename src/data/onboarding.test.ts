import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase, rpc: vi.fn() }))
vi.mock('./client.ts', () => ({ getClient: () => ({ ...db.fake.client, rpc: db.rpc }) }))

const { finishOnboarding, getOnboardingStatus, skipOnboarding } = await import('./onboarding.ts')

// Fake values only.
const HOUSEHOLD = 'h1'

beforeEach(() => {
  db.fake = createFakeSupabase()
  db.rpc.mockReset()
  db.rpc.mockResolvedValue({ data: null, error: null })
})

function seedHousehold(done: boolean, skipped = false) {
  db.fake.seed('households', [{ id: HOUSEHOLD, name: 'Minha casa', onboarding_done: done, onboarding_skipped: skipped }])
  db.fake.seed('household_members', [
    { household_id: HOUSEHOLD, user_id: 'founder', display_name: 'Ana', created_at: '2026-01-01T00:00:00Z' },
    { household_id: HOUSEHOLD, user_id: 'joined', display_name: null, created_at: '2026-02-01T00:00:00Z' },
  ])
}

describe('getOnboardingStatus', () => {
  it('a new household: not done, the first member is its founder', async () => {
    seedHousehold(false)
    expect(await getOnboardingStatus('founder')).toEqual({
      householdId: HOUSEHOLD,
      done: false,
      skipped: false,
      founder: true,
      displayName: 'Ana',
    })
  })

  it('a member who joined later is not the founder', async () => {
    seedHousehold(false)
    expect(await getOnboardingStatus('joined')).toMatchObject({ founder: false, displayName: null })
  })

  it('reads the done and skipped flags', async () => {
    seedHousehold(true, true)
    expect(await getOnboardingStatus('founder')).toMatchObject({ done: true, skipped: true })
  })

  it('null for a user without a household', async () => {
    expect(await getOnboardingStatus('admin')).toBeNull()
  })

  it('throws when the household cannot be read', async () => {
    db.fake.failNext('boom', { table: 'households' })
    await expect(getOnboardingStatus('founder')).rejects.toThrow('boom')
  })
})

describe('finishOnboarding', () => {
  it('sends the income, the plan and the month to one RPC', async () => {
    await finishOnboarding({
      householdId: HOUSEHOLD,
      displayName: '  Ana ',
      month: '2026-12-01',
      income: { profile: 'both', salaryCents: 400_000, revenueCents: 1_000_000, costsCents: 100_000, withdrawalCents: 900_000 },
      plan: { fixed: 650_000, cards: 0, daily: 390_000, savings: 260_000, other: 0 },
    })
    expect(db.rpc).toHaveBeenCalledWith('finish_onboarding', {
      p_household_id: HOUSEHOLD,
      p_display_name: 'Ana',
      p_month: '2026-12-01',
      p_profile: 'both',
      p_salary_cents: 400_000,
      p_revenue_cents: 1_000_000,
      p_costs_cents: 100_000,
      p_withdrawal_cents: 900_000,
      p_plan: { fixed: 650_000, cards: 0, daily: 390_000, savings: 260_000, other: 0 },
    })
  })

  it('throws when the database refuses', async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: 'onboarding_invalid' } })
    await expect(
      finishOnboarding({
        householdId: HOUSEHOLD,
        displayName: '',
        month: '2026-12-01',
        income: { profile: 'clt', salaryCents: 1, revenueCents: 0, costsCents: 0, withdrawalCents: 0 },
        plan: { fixed: 0, cards: 0, daily: 0, savings: 0, other: 2 },
      }),
    ).rejects.toThrow('onboarding_invalid')
  })
})

describe('skipOnboarding ("Fazer depois")', () => {
  it('calls the RPC without a plan, and without a name when none was typed', async () => {
    await skipOnboarding(HOUSEHOLD)
    expect(db.rpc).toHaveBeenCalledWith('finish_onboarding', expect.objectContaining({
      p_household_id: HOUSEHOLD,
      p_display_name: null,
      p_plan: null,
      p_profile: null,
    }))
  })

  it('keeps a typed name', async () => {
    await skipOnboarding(HOUSEHOLD, 'Bia')
    expect(db.rpc).toHaveBeenCalledWith('finish_onboarding', expect.objectContaining({ p_display_name: 'Bia', p_plan: null }))
  })
})

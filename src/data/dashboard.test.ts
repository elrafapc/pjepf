import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { getHouseholdStartMonth } = await import('./dashboard.ts')

beforeEach(() => {
  db.fake = createFakeSupabase()
})

describe('getHouseholdStartMonth', () => {
  it('is null for a household with no data', async () => {
    expect(await getHouseholdStartMonth()).toBeNull()
  })

  it('is the earliest month among plan items, monthly entries and transactions', async () => {
    const { client } = db.fake
    await client.from('recurring_items').insert([{ start_month: '2026-11-01' }, { start_month: '2026-12-01' }])
    await client.from('month_entries').insert({ month: '2026-10-01' })
    await client.from('transactions').insert({ competence_month: '2026-12-01' })
    expect(await getHouseholdStartMonth()).toBe('2026-10-01')

    await client.from('transactions').insert({ competence_month: '2026-09-01' })
    expect(await getHouseholdStartMonth()).toBe('2026-09-01')
  })
})

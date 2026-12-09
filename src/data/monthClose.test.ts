import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { createAccount } = await import('./accounts.ts')
const { closeMonth, closeMonthWithTransfer, getMonthClose, isMonthClosed, reopenMonth } = await import('./monthClose.ts')

// Fake values only.
const HOUSEHOLD = 'household-1'
const MONTH = '2026-12-01'

beforeEach(() => {
  db.fake = createFakeSupabase({
    accounts: { archived: false, opening_date: '2026-12-01', bank: null, goal_cents: null, closing_day: null, due_day: null },
    transactions: { category_id: null, description: null, transfer_group: null, month_entry_id: null },
  })
})

async function setup() {
  const checking = await createAccount(HOUSEHOLD, { type: 'checking', name: 'Conta', openingBalanceCents: 100_000 })
  const box = await createAccount(HOUSEHOLD, { type: 'savings', name: 'Reserva', openingBalanceCents: 20_000, goalCents: 100_000 })
  return { checking, box }
}

describe('close and reopen', () => {
  it('flags the month closed and clears the flag again, leaving other months alone', async () => {
    expect(await isMonthClosed(MONTH)).toBe(false)
    await closeMonth(HOUSEHOLD, MONTH)
    expect(await isMonthClosed(MONTH)).toBe(true)
    expect(await isMonthClosed('2027-01-01')).toBe(false)
    await reopenMonth(HOUSEHOLD, MONTH)
    expect(await isMonthClosed(MONTH)).toBe(false)
    expect(db.fake.tables.month_settings).toHaveLength(1)
  })
})

describe('closeMonthWithTransfer', () => {
  it('moves the amount into the box with the closed month as competence, then closes', async () => {
    const { checking, box } = await setup()
    await closeMonthWithTransfer(HOUSEHOLD, MONTH, { checking, savings: box, amountCents: 30_000 })
    const legs = db.fake.tables.transactions ?? []
    expect(legs.map((leg) => [leg.account_id, leg.amount_cents, leg.competence_month])).toEqual([
      [checking.id, -30_000, MONTH],
      [box.id, 30_000, MONTH],
    ])
    expect(await isMonthClosed(MONTH)).toBe(true)
  })

  it('removes the transfer again when the month cannot be closed', async () => {
    const { checking, box } = await setup()
    db.fake.failNext('boom', { table: 'month_settings', op: 'upsert' })
    await expect(closeMonthWithTransfer(HOUSEHOLD, MONTH, { checking, savings: box, amountCents: 30_000 })).rejects.toThrow()
    expect(db.fake.tables.transactions ?? []).toHaveLength(0)
    expect(await isMonthClosed(MONTH)).toBe(false)
  })
})

describe('getMonthClose', () => {
  it('returns the checking account and savings boxes with their balance', async () => {
    const { checking, box } = await setup()
    await closeMonthWithTransfer(HOUSEHOLD, MONTH, { checking, savings: box, amountCents: 30_000 })
    const state = await getMonthClose(MONTH)
    expect(state.closed).toBe(true)
    expect(state.checking?.id).toBe(checking.id)
    expect(state.boxes.map((item) => [item.name, item.balanceCents, item.goalCents])).toEqual([['Reserva', 50_000, 100_000]])
  })
})

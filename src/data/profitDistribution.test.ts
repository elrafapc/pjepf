import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { getProfitDistribution, receiveProfit, undoProfit, PROFIT_DESCRIPTION } = await import('./profitDistribution.ts')

// Fake values only.
const HOUSEHOLD = 'household-1'
const MONTH = '2026-03-01'

beforeEach(() => {
  db.fake = createFakeSupabase({
    transactions: { category_id: null, description: null, transfer_group: null, month_entry_id: null },
    month_settings: { profit_transaction_id: null },
  })
})

function seedChecking() {
  db.fake.seed('accounts', [
    { id: 'checking-1', household_id: HOUSEHOLD, type: 'checking', name: 'Conta', archived: false, opening_balance_cents: 0, opening_date: '2026-01-01', bank: null, goal_cents: null },
  ])
}

describe('profit distribution', () => {
  it('is not received by default', async () => {
    expect(await getProfitDistribution(MONTH)).toBeNull()
  })

  it('creates income in checking for the month and links it from month settings; undo deletes it', async () => {
    seedChecking()
    const received = await receiveProfit(HOUSEHOLD, MONTH, 700_000)
    expect(db.fake.tables.transactions).toEqual([
      expect.objectContaining({ account_id: 'checking-1', amount_cents: 700_000, type: 'income', competence_month: MONTH, description: PROFIT_DESCRIPTION }),
    ])
    expect(db.fake.tables.month_settings).toEqual([
      expect.objectContaining({ household_id: HOUSEHOLD, month: MONTH, profit_transaction_id: received.transactionId }),
    ])
    expect(await getProfitDistribution(MONTH)).toEqual({ transactionId: received.transactionId, amountCents: 700_000 })
    expect(await getProfitDistribution('2026-04-01')).toBeNull()

    await undoProfit(MONTH)
    expect(db.fake.tables.transactions).toHaveLength(0)
    expect(await getProfitDistribution(MONTH)).toBeNull()
  })

  it('never receives twice', async () => {
    seedChecking()
    await receiveProfit(HOUSEHOLD, MONTH, 700_000)
    await receiveProfit(HOUSEHOLD, MONTH, 700_000)
    expect(db.fake.tables.transactions).toHaveLength(1)
  })

  it('needs a checking account', async () => {
    await expect(receiveProfit(HOUSEHOLD, MONTH, 1)).rejects.toThrow('no checking account')
  })

  it('removes the income again when the link cannot be saved', async () => {
    seedChecking()
    db.fake.failNext('boom', { table: 'month_settings', op: 'upsert' })
    await expect(receiveProfit(HOUSEHOLD, MONTH, 1)).rejects.toThrow('Failed to save profit distribution: boom')
    expect(db.fake.tables.transactions).toHaveLength(0)
  })

  it('does nothing on undo when not received', async () => {
    await undoProfit(MONTH)
    expect(db.fake.calls.filter((call) => call.op === 'delete')).toHaveLength(0)
  })
})

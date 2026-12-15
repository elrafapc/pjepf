import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as ReturnType<typeof import('../test/fakeSupabase.ts').createFakeSupabase> }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { getSetupFacts } = await import('./setup.ts')

// Fake values only.
const account = (id: string, type: string, extra: object = {}) => ({
  id,
  type,
  name: id,
  opening_balance_cents: 0,
  archived: false,
  closing_day: type === 'card' ? 1 : null,
  due_day: type === 'card' ? 8 : null,
  ...extra,
})
const transaction = (extra: object) => ({ month_entry_id: null, ...extra })

beforeEach(() => {
  db.fake = createFakeSupabase()
})

describe('getSetupFacts', () => {
  it('has nothing for a new household', async () => {
    await expect(getSetupFacts()).resolves.toEqual({
      checkingBalanceSet: false,
      cardIds: [],
      cardsHaveEntries: false,
      hasFixedExpense: false,
      hasSavingsBox: false,
      hasDailyExpense: false,
    })
  })

  it('a conta corrente at zero (as the onboarding creates it) has no balance yet', async () => {
    db.fake.seed('accounts', [account('checking', 'checking')])
    expect((await getSetupFacts()).checkingBalanceSet).toBe(false)
  })

  it.each([
    ['an opening balance', 5_000, []],
    ['"Conferir saldo"', 0, [transaction({ account_id: 'checking', type: 'adjustment' })]],
  ])('the balance is informed by %s', async (_, opening, transactions) => {
    db.fake.seed('accounts', [account('checking', 'checking', { opening_balance_cents: opening })])
    db.fake.seed('transactions', transactions)
    expect((await getSetupFacts()).checkingBalanceSet).toBe(true)
  })

  it('finds cards, their entries, a box and a daily expense', async () => {
    db.fake.seed('accounts', [account('checking', 'checking'), account('card', 'card'), account('box', 'savings')])
    db.fake.seed('transactions', [
      transaction({ account_id: 'checking', type: 'expense' }),
      transaction({ account_id: 'card', type: 'preloaded_statement' }),
    ])
    await expect(getSetupFacts()).resolves.toMatchObject({
      cardIds: ['card'],
      cardsHaveEntries: true,
      hasSavingsBox: true,
      hasDailyExpense: true,
    })
  })

  it('a card out of use asks for nothing, and comes last (ADR-061)', async () => {
    db.fake.seed('accounts', [account('old', 'card', { in_use: false })])
    await expect(getSetupFacts()).resolves.toMatchObject({ cardIds: ['old'], cardsHaveEntries: true })
    db.fake.seed('accounts', [account('new', 'card')])
    await expect(getSetupFacts()).resolves.toMatchObject({ cardIds: ['new', 'old'], cardsHaveEntries: false })
  })

  it('a bill paid from the month plan is not a daily expense', async () => {
    db.fake.seed('accounts', [account('checking', 'checking')])
    db.fake.seed('transactions', [transaction({ account_id: 'checking', type: 'expense', month_entry_id: 'e1' })])
    expect((await getSetupFacts()).hasDailyExpense).toBe(false)
  })

  it.each([
    ['a recurring item', 'recurring_items', { kind: 'fixed' }],
    ['a one-off', 'month_entries', { kind: 'fixed', recurring_item_id: null }],
  ])('a fixed expense can be %s', async (_, table, row) => {
    db.fake.seed(table, [row])
    expect((await getSetupFacts()).hasFixedExpense).toBe(true)
  })
})

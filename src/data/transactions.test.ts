import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { createAccount } = await import('./accounts.ts')
const { createPlanIncome, deleteTransaction, deposit, getBalance, listMovements, listTransactions, localDate, recordYield, reconcile, withdraw } =
  await import('./transactions.ts')
const { balancesByAccount } = await import('../domain/balances.ts')

// Fake values only.
const HOUSEHOLD = 'household-1'
const DATE = '2026-12-08'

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

async function balances() {
  const accounts = (db.fake.tables.accounts ?? []).map((row) => ({ id: String(row.id), openingBalanceCents: Number(row.opening_balance_cents) }))
  return Object.fromEntries(balancesByAccount(accounts, await listMovements()))
}

describe('localDate', () => {
  it('formats the local calendar date', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})

describe('deposit', () => {
  it('moves money from checking into the savings box as two transfer legs', async () => {
    const { checking, box } = await setup()
    const legs = await deposit(checking, box, { amountCents: 30_000, date: DATE })
    expect(legs).toHaveLength(2)
    expect(legs[0]).toMatchObject({ accountId: checking.id, amountCents: -30_000, type: 'transfer', competenceMonth: '2026-12-01' })
    expect(legs[1]).toMatchObject({ accountId: box.id, amountCents: 30_000, type: 'transfer' })
    expect(legs[0]?.transferGroup).toBeTruthy()
    expect(legs[0]?.transferGroup).toBe(legs[1]?.transferGroup)
    expect(await balances()).toEqual({ [checking.id]: 70_000, [box.id]: 50_000 })
    // one request, so both legs are saved together
    expect(db.fake.calls.filter((call) => call.table === 'transactions' && call.op === 'insert')).toHaveLength(1)
  })

  it('rejects a zero amount and wrong account types', async () => {
    const { checking, box } = await setup()
    await expect(deposit(checking, box, { amountCents: 0 })).rejects.toThrow('Invalid amount')
    await expect(deposit(box, checking, { amountCents: 1 })).rejects.toThrow('Source must be a checking account')
  })
})

describe('recordYield', () => {
  it('adds a yield to the savings box only', async () => {
    const { checking, box } = await setup()
    await recordYield(box, { amountCents: 123, date: DATE })
    expect(await balances()).toEqual({ [checking.id]: 100_000, [box.id]: 20_123 })
    await expect(recordYield(checking, { amountCents: 1 })).rejects.toThrow('Account must be a savings account')
  })
})

describe('withdraw', () => {
  it('takes money out of the box into checking, keeping the reason on both legs', async () => {
    const { checking, box } = await setup()
    const legs = await withdraw(box, checking, { amountCents: 5_000, reason: ' Conserto do carro ', date: DATE })
    expect(legs[0]).toMatchObject({ accountId: box.id, amountCents: -5_000, type: 'withdrawal', description: 'Conserto do carro' })
    expect(legs[1]).toMatchObject({ accountId: checking.id, amountCents: 5_000, type: 'transfer', description: 'Conserto do carro' })
    expect(await balances()).toEqual({ [checking.id]: 105_000, [box.id]: 15_000 })
  })

  it('requires a reason', async () => {
    const { checking, box } = await setup()
    await expect(withdraw(box, checking, { amountCents: 5_000, reason: '  ' })).rejects.toThrow('needs a reason')
    expect(db.fake.tables.transactions ?? []).toHaveLength(0)
  })

  it('cannot take more than the balance', async () => {
    const { checking, box } = await setup()
    await expect(withdraw(box, checking, { amountCents: 20_001, reason: 'x' })).rejects.toThrow('larger than the balance')
    await withdraw(box, checking, { amountCents: 20_000, reason: 'x' })
    expect(await getBalance(box)).toBe(0)
  })
})

describe('reconcile', () => {
  it('records the difference to the real balance as an adjustment', async () => {
    const { checking } = await setup()
    const adjustment = await reconcile(checking.id, 91_500, DATE)
    expect(adjustment).toMatchObject({ accountId: checking.id, amountCents: -8_500, type: 'adjustment', date: DATE })
    expect(await getBalance(checking)).toBe(91_500)
  })

  it('records nothing when the balances already match', async () => {
    const { checking } = await setup()
    expect(await reconcile(checking.id, 100_000)).toBeNull()
    expect(db.fake.tables.transactions ?? []).toHaveLength(0)
  })

  it('handles a real balance below zero', async () => {
    const { checking } = await setup()
    await reconcile(checking.id, -1_000)
    expect(await getBalance(checking)).toBe(-1_000)
  })
})

describe('createPlanIncome / listTransactions / deleteTransaction', () => {
  it('creates income in checking with the competence month and entry link', async () => {
    const { checking } = await setup()
    const income = await createPlanIncome({
      account: checking,
      amountCents: 50_000,
      month: '2026-11-01',
      description: 'Pró-labore',
      monthEntryId: 'entry-1',
      date: DATE,
    })
    expect(income).toMatchObject({ type: 'income', amountCents: 50_000, competenceMonth: '2026-11-01', monthEntryId: 'entry-1', date: DATE })
  })

  it('only goes into a checking account', async () => {
    const { box } = await setup()
    await expect(createPlanIncome({ account: box, amountCents: 1, month: '2026-11-01', description: 'x' })).rejects.toThrow(
      'Account must be a checking account',
    )
  })

  it('lists an account in a date range, newest first, and deletes', async () => {
    const { checking, box } = await setup()
    await recordYield(box, { amountCents: 1, date: '2026-12-02' })
    const first = await createPlanIncome({ account: checking, amountCents: 1, month: '2026-12-01', description: 'a', date: '2026-12-03' })
    await createPlanIncome({ account: checking, amountCents: 2, month: '2026-12-01', description: 'b', date: '2026-12-20' })
    await createPlanIncome({ account: checking, amountCents: 4, month: '2027-01-01', description: 'd', date: '2027-01-01' })
    await createPlanIncome({ account: checking, amountCents: 3, month: '2026-11-01', description: 'c', date: '2026-11-30' })

    const december = await listTransactions({ accountId: checking.id, from: '2026-12-01', before: '2027-01-01' })
    expect(december.map((t) => t.description)).toEqual(['b', 'a'])

    await deleteTransaction(first.id)
    expect((await listTransactions({ accountId: checking.id })).map((t) => t.description)).toEqual(['d', 'b', 'c'])
  })

  it('reports database errors', async () => {
    db.fake.failNext('boom')
    await expect(listTransactions()).rejects.toThrow('Failed to load transactions: boom')
    db.fake.failNext('boom')
    await expect(deleteTransaction('x')).rejects.toThrow('Failed to delete transaction: boom')
  })
})

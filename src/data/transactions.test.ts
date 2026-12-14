import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { createAccount } = await import('./accounts.ts')
const { createBusinessTransfer, createDailyExpense, createPlanExpense, deletePlanTransaction, createPlanIncome, deleteManualTransaction, deleteTransaction, updateManualTransaction, deposit, getBalance, listMovements, listTransactions, localDate, reconcile, updateSavingsBalance, withdraw } =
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

describe('updateSavingsBalance', () => {
  it('records the difference in cents as a yield on the box only', async () => {
    const { checking, box } = await setup()
    const entry = await updateSavingsBalance(box, { balanceCents: 20_123, date: DATE })
    expect(entry).toMatchObject({ accountId: box.id, amountCents: 123, type: 'yield', categoryId: null, monthEntryId: null })
    expect(await balances()).toEqual({ [checking.id]: 100_000, [box.id]: 20_123 })
  })

  it('records nothing when the balances match', async () => {
    const { box } = await setup()
    expect(await updateSavingsBalance(box, { balanceCents: 20_000, date: DATE })).toBeNull()
    expect(await listTransactions({ accountId: box.id })).toEqual([])
  })

  it('records a lower balance only once confirmed', async () => {
    const { box } = await setup()
    await expect(updateSavingsBalance(box, { balanceCents: 19_999, date: DATE })).rejects.toThrow('needs to be confirmed')
    expect(await updateSavingsBalance(box, { balanceCents: 19_999, date: DATE, allowLoss: true })).toMatchObject({
      amountCents: -1,
      type: 'yield',
    })
  })

  it('compares with what the box held on the date', async () => {
    const { checking, box } = await setup()
    await deposit(checking, box, { amountCents: 5_000, date: DATE })
    const before = { ...box, openingDate: '2020-01-01' }
    expect(await updateSavingsBalance(before, { balanceCents: 20_010, date: '2020-01-02' })).toMatchObject({ amountCents: 10 })
  })

  it('refuses another account, a negative balance and dates outside the box', async () => {
    const { checking, box } = await setup()
    await expect(updateSavingsBalance(checking, { balanceCents: 1 })).rejects.toThrow('Account must be a savings account')
    await expect(updateSavingsBalance(box, { balanceCents: -1 })).rejects.toThrow('Invalid balance')
    await expect(updateSavingsBalance(box, { balanceCents: 1, date: '2999-01-01' })).rejects.toThrow('Invalid balance date')
    await expect(updateSavingsBalance(box, { balanceCents: 1, date: '1999-01-01' })).rejects.toThrow('Invalid balance date')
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

describe('createDailyExpense', () => {
  it('takes a categorized expense out of checking, competence = month of the date', async () => {
    const { checking } = await setup()
    const expense = await createDailyExpense({
      account: checking,
      amountCents: 4_590,
      categoryId: 'cat-1',
      description: ' Pão ',
      date: '2026-11-30',
    })
    expect(expense).toMatchObject({
      type: 'expense',
      amountCents: -4_590,
      categoryId: 'cat-1',
      description: 'Pão',
      date: '2026-11-30',
      competenceMonth: '2026-11-01',
      monthEntryId: null,
    })
    expect(await getBalance(checking)).toBe(95_410)
  })

  it('defaults to today and keeps an empty description as null', async () => {
    const { checking } = await setup()
    const expense = await createDailyExpense({ account: checking, amountCents: 1, categoryId: 'cat-1', description: '  ' })
    expect(expense).toMatchObject({ date: localDate(), description: null })
  })

  it('needs checking, a positive amount and a category', async () => {
    const { checking, box } = await setup()
    const base = { account: checking, amountCents: 1, categoryId: 'cat-1', description: '' }
    await expect(createDailyExpense({ ...base, account: box })).rejects.toThrow('Account must be a checking account')
    await expect(createDailyExpense({ ...base, amountCents: 0 })).rejects.toThrow('Invalid amount')
    await expect(createDailyExpense({ ...base, categoryId: '' })).rejects.toThrow('needs a category')
  })
})

describe('createPlanExpense', () => {
  it('takes the amount out of checking as an expense, with competence and entry link', async () => {
    const { checking } = await setup()
    const expense = await createPlanExpense({
      account: checking,
      amountCents: 25_000,
      month: '2026-11-01',
      description: 'Escola',
      monthEntryId: 'entry-2',
      date: DATE,
    })
    expect(expense).toMatchObject({ type: 'expense', amountCents: -25_000, competenceMonth: '2026-11-01', monthEntryId: 'entry-2', date: DATE })
    expect(await getBalance(checking)).toBe(75_000)
  })

  it('only comes out of a checking or business account, with a positive amount and valid month', async () => {
    const { checking, box } = await setup()
    await expect(createPlanExpense({ account: box, amountCents: 1, month: '2026-11-01', description: 'x' })).rejects.toThrow(
      'Account must be a checking or business account',
    )
    await expect(createPlanExpense({ account: checking, amountCents: 0, month: '2026-11-01', description: 'x' })).rejects.toThrow(
      'Invalid amount',
    )
    await expect(createPlanExpense({ account: checking, amountCents: 1, month: '2026-11', description: 'x' })).rejects.toThrow(
      'Invalid month',
    )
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

  it('only goes into a checking or business account', async () => {
    const { box } = await setup()
    await expect(createPlanIncome({ account: box, amountCents: 1, month: '2026-11-01', description: 'x' })).rejects.toThrow(
      'Account must be a checking or business account',
    )
  })

  it('lists an account in a date range, newest first, and deletes', async () => {
    const { checking, box } = await setup()
    await updateSavingsBalance({ ...box, openingDate: '2020-01-01' }, { balanceCents: box.openingBalanceCents + 1, date: '2026-12-02' })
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

describe('updateManualTransaction / deleteManualTransaction (T11a)', () => {
  async function daily() {
    const { checking } = await setup()
    const expense = await createDailyExpense({ account: checking, amountCents: 2_500, categoryId: 'cat-1', description: 'Pão', date: DATE })
    return { checking, expense }
  }

  it('edits amount, category, description and date of a daily expense, keeping it an expense', async () => {
    const { checking, expense } = await daily()
    const edited = await updateManualTransaction(expense.id, {
      amountCents: 4_000,
      categoryId: 'cat-2',
      description: '  Mercado ',
      date: '2026-11-30',
    })
    expect(edited).toMatchObject({
      amountCents: -4_000,
      categoryId: 'cat-2',
      description: 'Mercado',
      date: '2026-11-30',
      competenceMonth: '2026-11-01',
      type: 'expense',
    })
    expect(await getBalance(checking)).toBe(96_000)
  })

  it('keeps the sign of an adjustment and refuses a category on it', async () => {
    const { checking } = await setup()
    const adjustment = await reconcile(checking.id, 110_000, DATE)
    expect(adjustment?.amountCents).toBe(10_000)
    expect((await updateManualTransaction(adjustment!.id, { amountCents: 7_000 })).amountCents).toBe(7_000)
    const negative = await reconcile(checking.id, 100_000, DATE)
    expect((await updateManualTransaction(negative!.id, { amountCents: 500 })).amountCents).toBe(-500)
    await expect(updateManualTransaction(negative!.id, { categoryId: 'cat-1' })).rejects.toThrow('Only an expense')
  })

  it('validates the edit', async () => {
    const { expense } = await daily()
    await expect(updateManualTransaction(expense.id, { amountCents: 0 })).rejects.toThrow('Invalid amount')
    await expect(updateManualTransaction(expense.id, { categoryId: '' })).rejects.toThrow('needs a category')
    await expect(updateManualTransaction(expense.id, { date: '2026-13-01' })).rejects.toThrow()
  })

  it('an empty description clears it; an empty edit changes nothing', async () => {
    const { expense } = await daily()
    expect((await updateManualTransaction(expense.id, { description: ' ' })).description).toBeNull()
    expect((await updateManualTransaction(expense.id, {})).amountCents).toBe(-2_500)
  })

  it('deletes a daily expense and the balance goes back', async () => {
    const { checking, expense } = await daily()
    expect(await getBalance(checking)).toBe(97_500)
    await deleteManualTransaction(expense.id)
    expect(await getBalance(checking)).toBe(100_000)
  })

  it('refuses plan transactions and transfers', async () => {
    const { checking, box } = await setup()
    const paid = await createPlanExpense({ account: checking, amountCents: 1_000, month: '2026-12-01', description: 'Luz', monthEntryId: 'entry-1' })
    const profit = await createPlanIncome({ account: checking, amountCents: 1_000, month: '2026-12-01', description: 'Distribuição de lucro' })
    const [transferOut] = await deposit(checking, box, { amountCents: 1_000, date: DATE })
    for (const transaction of [paid, profit, transferOut!]) {
      await expect(updateManualTransaction(transaction.id, { amountCents: 5 })).rejects.toThrow('Only daily expenses, adjustments and pre-loaded statements')
      await expect(deleteManualTransaction(transaction.id)).rejects.toThrow('Only daily expenses, adjustments and pre-loaded statements')
    }
    expect(db.fake.tables.transactions).toHaveLength(4)
  })
})

describe('business account (ADR-031)', () => {
  async function setupBusiness() {
    const { checking } = await setup()
    const business = await createAccount(HOUSEHOLD, { type: 'business', name: 'Conta PJ', openingBalanceCents: 0 })
    return { checking, business }
  }

  it('moves a month through both accounts: revenue, costs, owner salary and a distribution', async () => {
    const { checking, business } = await setupBusiness()
    const month = '2026-12-01'
    await createPlanIncome({ account: business, amountCents: 1_000_000, month, description: 'Receita', date: DATE })
    await createPlanExpense({ account: business, amountCents: 300_000, month, description: 'Custos', date: DATE })
    await createBusinessTransfer({ business, checking, amountCents: 100_000, month, description: 'Pró-labore', monthEntryId: 'entry-1', date: DATE })
    await createBusinessTransfer({ business, checking, amountCents: 400_000, month, description: 'Distribuição de lucro', date: DATE })
    // 10,000 − 3,000 − 1,000 − 4,000
    expect(await getBalance(business)).toBe(200_000)
    // Checking started at 1,000.00 and received 1,000.00 + 4,000.00.
    expect(await getBalance(checking)).toBe(100_000 + 500_000)
  })

  it('saves a transfer as two legs sharing a group, both with the month entry', async () => {
    const { checking, business } = await setupBusiness()
    const [out, into] = await createBusinessTransfer({
      business,
      checking,
      amountCents: 100_000,
      month: '2026-11-01',
      description: 'Pró-labore',
      monthEntryId: 'entry-1',
      date: DATE,
    })
    expect(out).toMatchObject({ accountId: business.id, amountCents: -100_000, type: 'transfer', monthEntryId: 'entry-1', competenceMonth: '2026-11-01' })
    expect(into).toMatchObject({ accountId: checking.id, amountCents: 100_000, type: 'transfer', monthEntryId: 'entry-1' })
    expect(out.transferGroup).toBe(into.transferGroup)
    expect(out.transferGroup).not.toBeNull()
  })

  it('refuses the wrong accounts', async () => {
    const { checking, business } = await setupBusiness()
    const base = { amountCents: 1, month: '2026-11-01', description: 'x' }
    await expect(createBusinessTransfer({ ...base, business: checking, checking })).rejects.toThrow('Source must be a business account')
    await expect(createBusinessTransfer({ ...base, business, checking: business })).rejects.toThrow('Destination must be a checking account')
  })

  it('deletePlanTransaction removes both legs of a transfer, or the single transaction', async () => {
    const { checking, business } = await setupBusiness()
    const [, into] = await createBusinessTransfer({ business, checking, amountCents: 100_000, month: '2026-11-01', description: 'Pró-labore', date: DATE })
    const income = await createPlanIncome({ account: business, amountCents: 5_000, month: '2026-11-01', description: 'Receita', date: DATE })
    await deletePlanTransaction(into.id)
    expect(await getBalance(business)).toBe(5_000)
    expect(await getBalance(checking)).toBe(100_000)
    await deletePlanTransaction(income.id)
    await deletePlanTransaction(income.id)
    expect(await listTransactions({ accountId: business.id })).toEqual([])
  })
})

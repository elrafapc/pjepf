import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const {
  createBalance,
  createDebt,
  DebtBalanceExistsError,
  deleteBalance,
  getDebt,
  listAllBalances,
  listBalances,
  listDebts,
  listPayments,
  setDebtArchived,
  updateBalance,
  updateDebt,
} = await import('./debts.ts')

// Fake values only.
const HOUSEHOLD = 'household-1'
const LOAN = { name: 'Financiamento', creditor: 'Banco Teste', originalCents: 20000000, startMonth: '2026-01-01' }

beforeEach(() => {
  db.fake = createFakeSupabase({ debts: { archived: false, creditor: null, installment_cents: null, installment_count: null } })
})

describe('debts', () => {
  it('creates, reads and lists a debt with optional installments', async () => {
    const debt = await createDebt(HOUSEHOLD, { ...LOAN, installmentCents: 250000, installmentCount: 80 })
    expect(debt).toEqual({
      id: expect.any(String),
      householdId: HOUSEHOLD,
      name: 'Financiamento',
      creditor: 'Banco Teste',
      originalCents: 20000000,
      startMonth: '2026-01-01',
      installmentCents: 250000,
      installmentCount: 80,
      archived: false,
    })
    expect(await getDebt(debt.id)).toEqual(debt)
    expect(await listDebts()).toEqual([debt])
  })

  it('trims the name, turns an empty creditor into null and refuses bad input', async () => {
    const debt = await createDebt(HOUSEHOLD, { ...LOAN, name: '  Carro ', creditor: '  ' })
    expect(debt).toMatchObject({ name: 'Carro', creditor: null, installmentCents: null, installmentCount: null })
    await expect(createDebt(HOUSEHOLD, { ...LOAN, name: ' ' })).rejects.toThrow('Name is required')
    await expect(createDebt(HOUSEHOLD, { ...LOAN, originalCents: 0 })).rejects.toThrow('original amount')
    await expect(createDebt(HOUSEHOLD, { ...LOAN, startMonth: '2026-01-15' })).rejects.toThrow('Invalid month')
    await expect(createDebt(HOUSEHOLD, { ...LOAN, installmentCents: -1 })).rejects.toThrow('installment amount')
    await expect(createDebt(HOUSEHOLD, { ...LOAN, installmentCount: 1.5 })).rejects.toThrow('installments')
  })

  it('edits a debt', async () => {
    const debt = await createDebt(HOUSEHOLD, LOAN)
    const edited = await updateDebt(debt.id, { ...LOAN, name: 'Apartamento', originalCents: 30000000 })
    expect(edited).toMatchObject({ id: debt.id, name: 'Apartamento', originalCents: 30000000 })
  })

  it('archives a paid-off debt out of the default list and brings it back', async () => {
    const debt = await createDebt(HOUSEHOLD, LOAN)
    await setDebtArchived(debt.id, true)
    expect(await listDebts()).toEqual([])
    expect(await listDebts({ includeArchived: true })).toEqual([expect.objectContaining({ id: debt.id, archived: true })])
    await setDebtArchived(debt.id, false)
    expect(await listDebts()).toHaveLength(1)
  })
})

describe('monthly balances', () => {
  it('saves one balance per month, oldest first, and lists them per debt or all', async () => {
    const debt = await createDebt(HOUSEHOLD, LOAN)
    const other = await createDebt(HOUSEHOLD, { ...LOAN, name: 'Carro' })
    await createBalance(debt, '2026-03-01', 19000000)
    await createBalance(debt, '2026-02-01', 19500000)
    await createBalance(other, '2026-02-01', 1000)
    expect((await listBalances(debt.id)).map((b) => [b.month, b.balanceCents])).toEqual([
      ['2026-02-01', 19500000],
      ['2026-03-01', 19000000],
    ])
    expect(await listAllBalances()).toHaveLength(3)
  })

  it('refuses a second balance in the same month', async () => {
    const debt = await createDebt(HOUSEHOLD, LOAN)
    await createBalance(debt, '2026-03-01', 100)
    db.fake.failNext('duplicate key', { table: 'debt_balances', op: 'insert', code: '23505' })
    await expect(createBalance(debt, '2026-03-01', 200)).rejects.toBeInstanceOf(DebtBalanceExistsError)
  })

  it('edits and deletes a balance', async () => {
    const debt = await createDebt(HOUSEHOLD, LOAN)
    const balance = await createBalance(debt, '2026-03-01', 100)
    expect(await updateBalance(balance.id, 90)).toMatchObject({ id: balance.id, month: '2026-03-01', balanceCents: 90 })
    await deleteBalance(balance.id)
    expect(await listBalances(debt.id)).toEqual([])
  })

  it('accepts a zero balance (paid off) and refuses negatives and bad months', async () => {
    const debt = await createDebt(HOUSEHOLD, LOAN)
    expect(await createBalance(debt, '2026-04-01', 0)).toMatchObject({ balanceCents: 0 })
    await expect(createBalance(debt, '2026-05-01', -1)).rejects.toThrow('balance')
    await expect(createBalance(debt, '2026-05-10', 1)).rejects.toThrow('Invalid month')
  })
})

describe('payments', () => {
  it('lists the transactions linked to the debt, newest first', async () => {
    const debt = await createDebt(HOUSEHOLD, LOAN)
    const row = (id: string, date: string, debt_id: string | null) => ({
      id,
      household_id: HOUSEHOLD,
      account_id: 'checking-1',
      date,
      competence_month: `${date.slice(0, 7)}-01`,
      amount_cents: -250000,
      type: 'expense',
      debt_id,
      description: 'Financiamento',
    })
    db.fake.seed('transactions', [
      row('t1', '2026-02-10', debt.id),
      row('t2', '2026-03-10', debt.id),
      row('t3', '2026-03-11', null),
    ])
    expect((await listPayments(debt.id)).map((payment) => payment.id)).toEqual(['t2', 't1'])
    expect((await listPayments(debt.id))[0]).toMatchObject({ amountCents: -250000, debtId: debt.id })
  })
})

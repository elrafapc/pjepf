import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'
import type { BudgetGroup } from '../domain/budget.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const {
  clearOverride,
  createOneOff,
  deleteOneOff,
  getMonth,
  markDone,
  markPending,
  overrideAmount,
  renameItem,
  skipMonth,
  updateOneOffAmount,
} = await import('./monthEntries.ts')
const { getBalance } = await import('./transactions.ts')
const { changeAmountFrom, changePercentFrom, createRecurringItem, endRecurringItem } = await import('./recurring.ts')
const { buildBudget } = await import('../domain/budget.ts')

// Fake values only.
const HOUSEHOLD = 'household-1'

beforeEach(() => {
  db.fake = createFakeSupabase({
    recurring_items: { end_month: null, is_owner_salary: false, category_id: null },
    month_entries: { recurring_item_id: null, name: null, amount_cents: null, status: 'pending', transaction_id: null },
  })
})

const CHECKING = { id: 'checking-1', household_id: HOUSEHOLD, type: 'checking', name: 'Conta', archived: false }

function seedChecking() {
  db.fake.seed('accounts', [{ ...CHECKING, opening_balance_cents: 0, opening_date: '2026-01-01', goal_cents: null, bank: null }])
}

const BUSINESS = { id: 'business-1', household_id: HOUSEHOLD, type: 'business', name: 'Conta PJ', archived: false }

function seedBusiness() {
  db.fake.seed('accounts', [{ ...BUSINESS, opening_balance_cents: 0, opening_date: '2026-01-01', goal_cents: null, bank: null }])
}

const balanceOf = (account: { id: string }) => getBalance({ id: account.id, openingBalanceCents: 0 })

const transactions = () => db.fake.tables.transactions ?? []

async function createRent() {
  return createRecurringItem(HOUSEHOLD, {
    kind: 'fixed',
    name: 'Aluguel',
    defaultAmountCents: 100000,
    startMonth: '2026-01-01',
  })
}

async function amountIn(month: string) {
  return (await getMonth(month)).map((item) => item.amountCents)
}

describe('getMonth', () => {
  it('builds the month from items, amount changes and entries', async () => {
    const rent = await createRent()
    await changeAmountFrom(rent.id, '2026-02-01', 110000)
    await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'other_outflow', name: 'Conserto', amountCents: 45000 })

    expect(await getMonth('2026-03-01')).toEqual([
      expect.objectContaining({ recurringItemId: rent.id, entryId: null, amountCents: 110000, amountSource: 'amount_change' }),
      expect.objectContaining({ recurringItemId: null, name: 'Conserto', amountCents: 45000, amountSource: 'one_off' }),
    ])
  })

  it('creates no entry just by reading', async () => {
    await createRent()
    await getMonth('2026-03-01')
    expect(db.fake.tables.month_entries ?? []).toHaveLength(0)
  })

  it('queries only what can affect the month', async () => {
    await getMonth('2026-03-01')
    const filters = Object.fromEntries(db.fake.calls.map((call) => [call.table, call.filters]))
    expect(filters).toEqual({
      // The income profile, which may leave the CNPJ out (ADR-051).
      households: [],
      recurring_items: ['start_month<=2026-03-01', 'or(end_month.is.null,end_month.gte.2026-03-01)'],
      recurring_amounts: ['from_month<=2026-03-01'],
      month_entries: ['month=2026-03-01'],
    })
  })

  it('hides items that have not started or have ended', async () => {
    const rent = await createRent()
    await endRecurringItem(rent.id, '2026-10-01')
    expect(await amountIn('2025-12-01')).toEqual([])
    expect(await amountIn('2026-10-01')).toEqual([])
  })

  it('converts bigint values that arrive as strings', async () => {
    db.fake.seed('recurring_items', [
      { household_id: HOUSEHOLD, kind: 'fixed', name: 'Aluguel', default_amount_cents: '100000', start_month: '2026-01-01' },
    ])
    expect(await amountIn('2026-03-01')).toEqual([100000])
  })

  it('rejects an invalid month', async () => {
    await expect(getMonth('2026-03-02')).rejects.toThrow('Invalid month')
  })

  it.each(['recurring_items', 'recurring_amounts', 'month_entries'])('throws when %s fails to load', async (table) => {
    db.fake.failNext('boom', { table })
    await expect(getMonth('2026-03-01')).rejects.toThrow('Failed to load month: boom')
  })
})

describe('overrideAmount', () => {
  it('overriding March then reading February and April returns the default amounts', async () => {
    const rent = await createRent()
    await overrideAmount(rent.id, '2026-03-01', 120000)
    expect(await amountIn('2026-02-01')).toEqual([100000])
    expect(await amountIn('2026-03-01')).toEqual([120000])
    expect(await amountIn('2026-04-01')).toEqual([100000])
  })

  it('creates the entry on demand, then updates the same row', async () => {
    const rent = await createRent()
    const first = await overrideAmount(rent.id, '2026-03-01', 120000)
    expect(first).toEqual({
      id: expect.any(String),
      householdId: HOUSEHOLD,
      month: '2026-03-01',
      recurringItemId: rent.id,
      kind: 'fixed',
      name: null,
      amountCents: 120000,
      status: 'pending',
      transactionId: null,
      budgetGroupId: null,
      debtId: null,
    })
    const second = await overrideAmount(rent.id, '2026-03-01', 125000)
    expect(second.id).toBe(first.id)
    expect(db.fake.tables.month_entries).toHaveLength(1)
    expect(await amountIn('2026-03-01')).toEqual([125000])
  })

  it('keeps the status when overriding a paid month', async () => {
    seedChecking()
    const rent = await createRent()
    await markDone({ month: '2026-03-01', recurringItemId: rent.id, entryId: null })
    const entry = await overrideAmount(rent.id, '2026-03-01', 120000)
    expect(entry).toMatchObject({ status: 'done', amountCents: 120000 })
  })

  it('beats a change from the month on, for that month only', async () => {
    const rent = await createRent()
    await changeAmountFrom(rent.id, '2026-02-01', 110000)
    await overrideAmount(rent.id, '2026-03-01', 120000)
    expect(await amountIn('2026-03-01')).toEqual([120000])
    expect(await amountIn('2026-04-01')).toEqual([110000])
  })

  it('rejects a month where the item does not appear', async () => {
    const rent = await createRent()
    await expect(overrideAmount(rent.id, '2025-12-01', 1)).rejects.toThrow('does not appear')
  })

  it('validates month and amount', async () => {
    const rent = await createRent()
    await expect(overrideAmount(rent.id, '2026-03', 1)).rejects.toThrow('Invalid month')
    await expect(overrideAmount(rent.id, '2026-03-01', 1.5)).rejects.toThrow('Invalid amount')
  })

  it('throws on a database error', async () => {
    const rent = await createRent()
    db.fake.failNext('boom', { op: 'upsert' })
    await expect(overrideAmount(rent.id, '2026-03-01', 1)).rejects.toThrow('Failed to save month entry: boom')
  })
})

describe('createOneOff', () => {
  it('shows only in its month', async () => {
    const entry = await createOneOff(HOUSEHOLD, {
      month: '2026-03-01',
      kind: 'personal_income',
      name: ' Venda ',
      amountCents: 30000,
    })
    expect(entry).toMatchObject({ recurringItemId: null, name: 'Venda', amountCents: 30000, status: 'pending' })
    expect(await amountIn('2026-02-01')).toEqual([])
    expect(await amountIn('2026-03-01')).toEqual([30000])
    expect(await amountIn('2026-04-01')).toEqual([])
  })

  it('validates input', async () => {
    const base = { month: '2026-03-01', kind: 'fixed' as const, name: 'X', amountCents: 1 }
    await expect(createOneOff(HOUSEHOLD, { ...base, month: '2026-3-01' })).rejects.toThrow('Invalid month')
    await expect(createOneOff(HOUSEHOLD, { ...base, amountCents: -1 })).rejects.toThrow('Invalid amount')
    await expect(createOneOff(HOUSEHOLD, { ...base, name: ' ' })).rejects.toThrow('Name is required')
  })

  it('throws on a database error', async () => {
    db.fake.failNext('boom')
    await expect(
      createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'fixed', name: 'X', amountCents: 1 }),
    ).rejects.toThrow('Failed to create one-off: boom')
  })
})

describe('markDone / markPending', () => {
  it('marks a recurring item paid in one month only, creating its entry, and undoes it', async () => {
    seedChecking()
    const rent = await createRent()
    const [march] = await getMonth('2026-03-01')
    const done = await markDone(march!)
    expect(done).toMatchObject({ recurringItemId: rent.id, month: '2026-03-01', status: 'done', amountCents: null })

    expect((await getMonth('2026-03-01'))[0]).toMatchObject({ status: 'done', entryId: done.id, amountCents: 100000 })
    expect((await getMonth('2026-04-01'))[0]).toMatchObject({ status: 'pending', entryId: null })

    const [paidMarch] = await getMonth('2026-03-01')
    const undone = await markPending(paidMarch!)
    expect(undone).toMatchObject({ id: done.id, status: 'pending' })
    expect((await getMonth('2026-03-01'))[0]?.status).toBe('pending')
  })

  it('marks received without an existing entry via the recurring item (upsert)', async () => {
    seedBusiness()
    const salary = await createRecurringItem(HOUSEHOLD, {
      kind: 'business_revenue',
      name: 'Cliente',
      defaultAmountCents: 500000,
      startMonth: '2026-01-01',
    })
    await markDone({ month: '2026-05-01', recurringItemId: salary.id, entryId: null })
    await markPending({ month: '2026-05-01', recurringItemId: salary.id, entryId: null })
    expect(db.fake.tables.month_entries).toHaveLength(1)
    expect((await getMonth('2026-05-01'))[0]?.status).toBe('pending')
  })

  it('marks a one-off paid and undoes it by entry id', async () => {
    seedChecking()
    const oneOff = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'other_outflow', name: 'X', amountCents: 1 })
    const ref = { month: '2026-03-01', recurringItemId: null, entryId: oneOff.id }
    expect((await markDone(ref)).status).toBe('done')
    expect((await getMonth('2026-03-01'))[0]?.status).toBe('done')
    expect((await markPending(ref)).status).toBe('pending')
  })

  it('rejects a month where the recurring item does not appear', async () => {
    const rent = await createRent()
    await expect(markDone({ month: '2025-12-01', recurringItemId: rent.id, entryId: null })).rejects.toThrow('does not appear')
  })

  it('rejects a reference with neither entry nor item', async () => {
    await expect(markDone({ month: '2026-03-01', recurringItemId: null, entryId: null })).rejects.toThrow(
      'needs an entry or a recurring item',
    )
  })

  it('throws on a database error', async () => {
    seedChecking()
    const oneOff = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'other_outflow', name: 'X', amountCents: 1 })
    db.fake.failNext('boom', { table: 'month_entries', op: 'update' })
    await expect(markDone({ month: '2026-03-01', recurringItemId: null, entryId: oneOff.id })).rejects.toThrow(
      'Failed to update status: boom',
    )
  })
})

describe('markDone / markPending: income into checking (ADR-017) and the business account (ADR-031)', () => {
  async function createSalary() {
    return createRecurringItem(HOUSEHOLD, {
      kind: 'business_cost',
      name: 'Pró-labore',
      defaultAmountCents: 100000,
      startMonth: '2026-01-01',
      isOwnerSalary: true,
    })
  }

  it("moves the owner's salary from the business account to checking, and removes both legs on undo", async () => {
    seedChecking()
    seedBusiness()
    const salary = await createSalary()
    await changeAmountFrom(salary.id, '2026-03-01', 120000)

    const done = await markDone({ month: '2026-03-01', recurringItemId: salary.id, entryId: null })
    const common = {
      household_id: HOUSEHOLD,
      type: 'transfer',
      competence_month: '2026-03-01',
      description: 'Pró-labore',
      month_entry_id: done.id,
      transfer_group: expect.any(String),
    }
    expect(transactions()).toEqual([
      expect.objectContaining({ ...common, account_id: BUSINESS.id, amount_cents: -120000 }),
      expect.objectContaining({ ...common, account_id: CHECKING.id, amount_cents: 120000 }),
    ])
    // The entry links the checking leg.
    expect(done).toMatchObject({ status: 'done', transactionId: transactions()[1]?.id })
    expect(db.fake.tables.month_entries).toHaveLength(1)

    const undone = await markPending({ month: '2026-03-01', recurringItemId: salary.id, entryId: null })
    expect(undone).toMatchObject({ status: 'pending', transactionId: null })
    expect(transactions()).toHaveLength(0)
  })

  it('creates income for a one-off personal income, with its own amount', async () => {
    seedChecking()
    const refund = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'personal_income', name: 'Reembolso', amountCents: 5000 })
    await markDone({ month: '2026-03-01', recurringItemId: null, entryId: refund.id })
    expect(transactions()).toEqual([expect.objectContaining({ amount_cents: 5000, month_entry_id: refund.id })])
  })

  it('never creates the income twice', async () => {
    seedChecking()
    seedBusiness()
    const salary = await createSalary()
    const ref = { month: '2026-03-01', recurringItemId: salary.id, entryId: null }
    await markDone(ref)
    await markDone(ref)
    expect(transactions()).toHaveLength(2)
  })

  it('moves business revenue into and other costs out of the business account only', async () => {
    seedChecking()
    seedBusiness()
    const revenue = await createRecurringItem(HOUSEHOLD, { kind: 'business_revenue', name: 'Cliente', defaultAmountCents: 1000, startMonth: '2026-01-01' })
    const tax = await createRecurringItem(HOUSEHOLD, { kind: 'business_cost', name: 'Imposto', defaultAmountCents: 400, startMonth: '2026-01-01' })
    await markDone({ month: '2026-03-01', recurringItemId: revenue.id, entryId: null })
    await markDone({ month: '2026-03-01', recurringItemId: tax.id, entryId: null })
    expect(transactions()).toEqual([
      expect.objectContaining({ account_id: BUSINESS.id, type: 'income', amount_cents: 1000, description: 'Cliente' }),
      expect.objectContaining({ account_id: BUSINESS.id, type: 'expense', amount_cents: -400, description: 'Imposto' }),
    ])
    expect(await balanceOf(BUSINESS)).toBe(600)
    expect(await balanceOf(CHECKING)).toBe(0)
    await markPending({ month: '2026-03-01', recurringItemId: revenue.id, entryId: null })
    expect(await balanceOf(BUSINESS)).toBe(-400)
  })

  it('a cost paid above plan lowers the business balance by what was paid', async () => {
    seedBusiness()
    const revenue = await createRecurringItem(HOUSEHOLD, { kind: 'business_revenue', name: 'Cliente', defaultAmountCents: 1000000, startMonth: '2026-01-01' })
    const accountant = await createRecurringItem(HOUSEHOLD, { kind: 'business_cost', name: 'Contador', defaultAmountCents: 200000, startMonth: '2026-01-01' })
    await overrideAmount(accountant.id, '2026-03-01', 250000)
    await markDone({ month: '2026-03-01', recurringItemId: revenue.id, entryId: null })
    await markDone({ month: '2026-03-01', recurringItemId: accountant.id, entryId: null })
    expect(await balanceOf(BUSINESS)).toBe(750000)
  })

  it('creates no transaction for a zero amount', async () => {
    seedChecking()
    const zero = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'personal_income', name: 'Zero', amountCents: 0 })
    await markDone({ month: '2026-03-01', recurringItemId: null, entryId: zero.id })
    expect(transactions()).toHaveLength(0)
  })

  it('refuses business items without a business account and leaves them pending', async () => {
    seedChecking()
    const salary = await createSalary()
    const revenue = await createRecurringItem(HOUSEHOLD, { kind: 'business_revenue', name: 'Cliente', defaultAmountCents: 1000, startMonth: '2026-01-01' })
    await expect(markDone({ month: '2026-03-01', recurringItemId: salary.id, entryId: null })).rejects.toThrow(
      'no business account',
    )
    await expect(markDone({ month: '2026-03-01', recurringItemId: revenue.id, entryId: null })).rejects.toThrow(
      'no business account',
    )
    expect((await getMonth('2026-03-01')).map((item) => item.status)).toEqual(['pending', 'pending'])
    expect(transactions()).toHaveLength(0)
  })

  it("refuses the owner's salary without a checking account and leaves it pending", async () => {
    seedBusiness()
    const salary = await createSalary()
    await expect(markDone({ month: '2026-03-01', recurringItemId: salary.id, entryId: null })).rejects.toThrow(
      'no checking account',
    )
    expect((await getMonth('2026-03-01'))[0]?.status).toBe('pending')
  })

  it('deletes both transfer legs again when the entry cannot be marked done', async () => {
    seedChecking()
    seedBusiness()
    const salary = await createSalary()
    db.fake.failNext('boom', { table: 'month_entries', op: 'update' })
    await expect(markDone({ month: '2026-03-01', recurringItemId: salary.id, entryId: null })).rejects.toThrow('boom')
    expect(transactions()).toHaveLength(0)
  })

  it('deletes the income again when the entry cannot be marked done', async () => {
    seedChecking()
    const refund = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'personal_income', name: 'Reembolso', amountCents: 5000 })
    db.fake.failNext('boom', { table: 'month_entries', op: 'update' })
    await expect(markDone({ month: '2026-03-01', recurringItemId: null, entryId: refund.id })).rejects.toThrow('boom')
    expect(transactions()).toHaveLength(0)
  })
})

describe('markDone / markPending: outflows out of checking (ADR-018)', () => {
  it('creates an expense in checking when a fixed expense is paid, and removes it on undo', async () => {
    seedChecking()
    const rent = await createRent()
    await changeAmountFrom(rent.id, '2026-03-01', 110000)

    const done = await markDone({ month: '2026-03-01', recurringItemId: rent.id, entryId: null })
    expect(transactions()).toEqual([
      expect.objectContaining({
        household_id: HOUSEHOLD,
        account_id: CHECKING.id,
        amount_cents: -110000,
        type: 'expense',
        competence_month: '2026-03-01',
        description: 'Aluguel',
        month_entry_id: done.id,
      }),
    ])
    expect(done).toMatchObject({ status: 'done', transactionId: transactions()[0]?.id })

    const undone = await markPending({ month: '2026-03-01', recurringItemId: rent.id, entryId: null })
    expect(undone).toMatchObject({ status: 'pending', transactionId: null })
    expect(transactions()).toHaveLength(0)
  })

  it('pays a one-off other outflow with its own amount', async () => {
    seedChecking()
    const gift = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'other_outflow', name: 'Presente', amountCents: 15000 })
    await markDone({ month: '2026-03-01', recurringItemId: null, entryId: gift.id })
    expect(transactions()).toEqual([
      expect.objectContaining({ amount_cents: -15000, type: 'expense', month_entry_id: gift.id }),
    ])
  })

  it('pays the overridden amount of the month', async () => {
    seedChecking()
    const rent = await createRent()
    await overrideAmount(rent.id, '2026-03-01', 90000)
    await markDone({ month: '2026-03-01', recurringItemId: rent.id, entryId: null })
    expect(transactions()).toEqual([expect.objectContaining({ amount_cents: -90000 })])
  })

  it('never creates the expense twice, and only touches its own month', async () => {
    seedChecking()
    const rent = await createRent()
    const ref = { month: '2026-03-01', recurringItemId: rent.id, entryId: null }
    await markDone(ref)
    await markDone(ref)
    expect(transactions()).toHaveLength(1)
    expect((await getMonth('2026-04-01'))[0]).toMatchObject({ status: 'pending', transactionId: null })
  })

  it('creates no transaction for a zero amount', async () => {
    seedChecking()
    const zero = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'fixed', name: 'Zero', amountCents: 0 })
    await markDone({ month: '2026-03-01', recurringItemId: null, entryId: zero.id })
    expect(transactions()).toHaveLength(0)
  })

  it('refuses without a checking account and leaves the item pending', async () => {
    const rent = await createRent()
    await expect(markDone({ month: '2026-03-01', recurringItemId: rent.id, entryId: null })).rejects.toThrow(
      'no checking account',
    )
    expect((await getMonth('2026-03-01'))[0]?.status).toBe('pending')
  })

  it('deletes the expense again when the entry cannot be marked done', async () => {
    seedChecking()
    const gift = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'other_outflow', name: 'Presente', amountCents: 15000 })
    db.fake.failNext('boom', { table: 'month_entries', op: 'update' })
    await expect(markDone({ month: '2026-03-01', recurringItemId: null, entryId: gift.id })).rejects.toThrow('boom')
    expect(transactions()).toHaveLength(0)
  })
})

describe('updateOneOffAmount', () => {
  it('changes the one-off amount in its month', async () => {
    const oneOff = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'personal_income', name: 'Venda', amountCents: 30000 })
    const updated = await updateOneOffAmount(oneOff.id, 35000)
    expect(updated).toMatchObject({ id: oneOff.id, amountCents: 35000 })
    expect(await amountIn('2026-03-01')).toEqual([35000])
  })

  it("refuses a recurring item's entry", async () => {
    const rent = await createRent()
    const entry = await overrideAmount(rent.id, '2026-03-01', 120000)
    await expect(updateOneOffAmount(entry.id, 1)).rejects.toThrow('Failed to update one-off')
    expect(await amountIn('2026-03-01')).toEqual([120000])
  })

  it('validates the amount', async () => {
    await expect(updateOneOffAmount('x', -1)).rejects.toThrow('Invalid amount')
  })
})

describe('clearOverride', () => {
  it('lets the month follow the amount change again, keeping the status; a paid line keeps its paid amount', async () => {
    seedChecking()
    const rent = await createRent()
    await overrideAmount(rent.id, '2026-03-01', 120000)
    await markDone({ month: '2026-03-01', recurringItemId: rent.id, entryId: null })
    await changeAmountFrom(rent.id, '2026-03-01', 130000)
    expect(await amountIn('2026-03-01')).toEqual([120000])

    await clearOverride(rent.id, '2026-03-01')
    expect((await getMonth('2026-03-01'))[0]).toMatchObject({
      amountCents: 120000,
      amountSource: 'amount_change',
      amountFromPayment: true,
      status: 'done',
    })
  })

  it('touches no other month', async () => {
    const rent = await createRent()
    await overrideAmount(rent.id, '2026-02-01', 90000)
    await overrideAmount(rent.id, '2026-03-01', 120000)
    await clearOverride(rent.id, '2026-03-01')
    expect(await amountIn('2026-02-01')).toEqual([90000])
  })

  it('does nothing without an entry', async () => {
    const rent = await createRent()
    await clearOverride(rent.id, '2026-03-01')
    expect(db.fake.tables.month_entries ?? []).toHaveLength(0)
  })

  it('validates the month and reports errors', async () => {
    await expect(clearOverride('x', '2026-03')).rejects.toThrow('Invalid month')
    db.fake.failNext('boom')
    await expect(clearOverride('x', '2026-03-01')).rejects.toThrow('Failed to clear override: boom')
  })
})

describe('renameItem', () => {
  it('renames a recurring item in every month, past and future', async () => {
    const rent = await createRent()
    await overrideAmount(rent.id, '2026-03-01', 90000)
    await renameItem({ recurringItemId: rent.id, entryId: null }, '  Aluguel novo ')
    for (const month of ['2026-01-01', '2026-03-01', '2026-12-01']) {
      expect((await getMonth(month)).map((item) => item.name)).toEqual(['Aluguel novo'])
    }
    // The amount history is untouched.
    expect(await amountIn('2026-03-01')).toEqual([90000])
    expect(await amountIn('2026-04-01')).toEqual([100000])
  })

  it('renames a one-off in its month', async () => {
    const entry = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'other_outflow', name: 'Conserto', amountCents: 45000 })
    await renameItem({ recurringItemId: null, entryId: entry.id }, 'Conserto do carro')
    expect((await getMonth('2026-03-01')).map((item) => item.name)).toEqual(['Conserto do carro'])
  })

  it('requires a name and a reference', async () => {
    const rent = await createRent()
    await expect(renameItem({ recurringItemId: rent.id, entryId: null }, '  ')).rejects.toThrow('Name is required')
    await expect(renameItem({ recurringItemId: null, entryId: null }, 'X')).rejects.toThrow()
  })
})

describe('deleteOneOff', () => {
  async function createRepair() {
    return createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'other_outflow', name: 'Conserto', amountCents: 45000 })
  }

  it('deletes a pending one-off', async () => {
    const entry = await createRepair()
    await deleteOneOff(entry.id)
    expect(await getMonth('2026-03-01')).toEqual([])
  })

  it('deletes a paid one-off and its expense, so the checking balance goes back', async () => {
    seedChecking()
    const checking = { id: CHECKING.id, openingBalanceCents: 0 }
    const entry = await createRepair()
    await markDone({ month: '2026-03-01', recurringItemId: null, entryId: entry.id })
    expect(await getBalance(checking)).toBe(-45000)

    await deleteOneOff(entry.id)
    expect(transactions()).toHaveLength(0)
    expect(await getBalance(checking)).toBe(0)
    expect(await getMonth('2026-03-01')).toEqual([])
  })

  it('deletes a received one-off personal income and its income', async () => {
    seedChecking()
    const entry = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'personal_income', name: 'Reembolso', amountCents: 20000 })
    await markDone({ month: '2026-03-01', recurringItemId: null, entryId: entry.id })
    await deleteOneOff(entry.id)
    expect(await getBalance({ id: CHECKING.id, openingBalanceCents: 0 })).toBe(0)
  })

  it("never deletes a recurring item's entry", async () => {
    const rent = await createRent()
    const entry = await overrideAmount(rent.id, '2026-03-01', 90000)
    await expect(deleteOneOff(entry.id)).rejects.toThrow('ended from a month on')
    expect(await amountIn('2026-03-01')).toEqual([90000])
  })

  it('keeps the entry when its expense cannot be deleted', async () => {
    seedChecking()
    const entry = await createRepair()
    await markDone({ month: '2026-03-01', recurringItemId: null, entryId: entry.id })
    db.fake.failNext('boom', { table: 'transactions', op: 'delete' })
    await expect(deleteOneOff(entry.id)).rejects.toThrow('boom')
    expect(await getMonth('2026-03-01')).toHaveLength(1)
  })
})

describe('percent items (ADR-026)', () => {
  const MAR = '2026-03-01'

  async function setupPercentItem() {
    // revenue 10,000 − costs 3,000 (salary 1,000) → personal income 8,000
    const revenue = await createRecurringItem(HOUSEHOLD, { kind: 'business_revenue', name: 'Cliente', defaultAmountCents: 1000000, startMonth: '2026-01-01' })
    await createRecurringItem(HOUSEHOLD, { kind: 'business_cost', name: 'Pró-labore', defaultAmountCents: 100000, startMonth: '2026-01-01', isOwnerSalary: true })
    await createRecurringItem(HOUSEHOLD, { kind: 'business_cost', name: 'Contador', defaultAmountCents: 200000, startMonth: '2026-01-01' })
    const percentItem = await createRecurringItem(HOUSEHOLD, {
      kind: 'other_outflow',
      name: 'Item em %',
      defaultAmountCents: 0,
      startMonth: '2026-01-01',
      amountType: 'percent',
      percent: 1000,
      base: 'personal_income',
      budgetGroupId: 'group-fixos',
    })
    return { revenue, percentItem }
  }

  async function itemIn(month: string, id: string) {
    return (await getMonth(month)).find((item) => item.recurringItemId === id)
  }

  it('10% of personal income 8,000.00 → 800.00, in its budget group', async () => {
    const { percentItem } = await setupPercentItem()
    expect(await itemIn(MAR, percentItem.id)).toMatchObject({ amountCents: 80000, budgetGroupId: 'group-fixos', percent: 1000 })
  })

  it('recalculates when its base changes in that month', async () => {
    const { revenue, percentItem } = await setupPercentItem()
    await overrideAmount(revenue.id, MAR, 2000000)
    // revenue 20,000 − 3,000 → net profit 17,000; personal income 18,000
    expect((await itemIn(MAR, percentItem.id))?.amountCents).toBe(180000)
    expect((await itemIn('2026-04-01', percentItem.id))?.amountCents).toBe(80000)
  })

  it('skipping one month does not affect others; clearOverride brings it back', async () => {
    const { percentItem } = await setupPercentItem()
    await skipMonth(percentItem.id, MAR)
    expect((await itemIn('2026-02-01', percentItem.id))?.amountCents).toBe(80000)
    expect((await itemIn(MAR, percentItem.id))?.amountCents).toBe(0)
    expect((await itemIn('2026-04-01', percentItem.id))?.amountCents).toBe(80000)
    await clearOverride(percentItem.id, MAR)
    expect((await itemIn(MAR, percentItem.id))?.amountCents).toBe(80000)
  })

  it('never overrides a percent item with an amount, and never skips a fixed one', async () => {
    const { percentItem } = await setupPercentItem()
    const rent = await createRent()
    await expect(overrideAmount(percentItem.id, MAR, 5000)).rejects.toThrow('skip the month instead')
    await expect(skipMonth(rent.id, MAR)).rejects.toThrow('override its amount instead')
    expect(db.fake.tables.month_entries ?? []).toHaveLength(0)
  })

  it('paid → expense in checking with the computed amount (ADR-018)', async () => {
    seedChecking()
    const { percentItem } = await setupPercentItem()
    await markDone({ month: MAR, recurringItemId: percentItem.id, entryId: null })
    expect(transactions()).toEqual([
      expect.objectContaining({ type: 'expense', amount_cents: -80000, description: 'Item em %', month_entry_id: expect.any(String) }),
    ])
    expect(await itemIn(MAR, percentItem.id)).toMatchObject({ status: 'done', amountCents: 80000 })
  })

  it('a one-off outflow keeps its group', async () => {
    await createOneOff(HOUSEHOLD, { month: MAR, kind: 'other_outflow', name: 'Avulso', amountCents: 5000, budgetGroupId: 'group-fixos' })
    expect((await getMonth(MAR))[0]).toMatchObject({ name: 'Avulso', budgetGroupId: 'group-fixos' })
    await expect(
      createOneOff(HOUSEHOLD, { month: MAR, kind: 'personal_income', name: 'X', amountCents: 1, budgetGroupId: 'group-outros' }),
    ).rejects.toThrow('Only outflows')
  })
})

describe('paid lines keep the paid amount (ADR-026, amended)', () => {
  const MAR = '2026-03-01'
  const APR = '2026-04-01'
  const FIXOS: BudgetGroup = { id: 'group-fixos', name: 'Fixos', kind: 'items', defaultValue: { type: 'percent', value: 5000 }, sort: 1, archived: false }

  /** Revenue 10,000 → personal income 10,000; a 10% item (1,000) and a fixed R$ 500 item, both in Fixos. */
  async function setup() {
    seedChecking()
    seedBusiness()
    const revenue = await createRecurringItem(HOUSEHOLD, { kind: 'business_revenue', name: 'Cliente', defaultAmountCents: 1000000, startMonth: '2026-01-01' })
    const percentItem = await createRecurringItem(HOUSEHOLD, {
      kind: 'fixed',
      name: 'Item em %',
      defaultAmountCents: 0,
      startMonth: '2026-01-01',
      amountType: 'percent',
      percent: 1000,
      base: 'personal_income',
      budgetGroupId: 'group-fixos',
    })
    const fixedItem = await createRecurringItem(HOUSEHOLD, {
      kind: 'fixed',
      name: 'Item fixo',
      defaultAmountCents: 50000,
      startMonth: '2026-01-01',
      budgetGroupId: 'group-fixos',
    })
    await markDone({ month: MAR, recurringItemId: percentItem.id, entryId: null })
    await markDone({ month: MAR, recurringItemId: fixedItem.id, entryId: null })
    return { revenue, percentItem, fixedItem }
  }

  async function amounts(month: string, ids: string[]) {
    const items = await getMonth(month)
    return ids.map((id) => items.find((item) => item.recurringItemId === id)?.amountCents)
  }

  async function fixosPaid(month: string) {
    const items = await getMonth(month)
    const budget = buildBudget({ groups: [FIXOS], monthValues: [], items, dailySpentCents: 0, cards: { totalCents: 0, paidCents: 0 }, savingsTransferredCents: 0 })
    return budget.rows[0]?.paidCents
  }

  it('income change in the paid month: paid lines and the Plano paid total stay; the unpaid month follows', async () => {
    const { revenue, percentItem, fixedItem } = await setup()
    expect(await amounts(MAR, [percentItem.id, fixedItem.id])).toEqual([100000, 50000])
    expect(await fixosPaid(MAR)).toBe(150000)

    await overrideAmount(revenue.id, MAR, 2000000)
    await changeAmountFrom(revenue.id, MAR, 3000000)
    expect(await amounts(MAR, [percentItem.id, fixedItem.id])).toEqual([100000, 50000])
    expect(await fixosPaid(MAR)).toBe(150000)
    // April is not paid: 10% of the new income (30,000).
    expect(await amounts(APR, [percentItem.id, fixedItem.id])).toEqual([300000, 50000])
  })

  it('"a partir deste mês" edits from the paid month: paid lines stay; the unpaid month takes the new values', async () => {
    const { percentItem, fixedItem } = await setup()
    await changePercentFrom(percentItem.id, MAR, 1500)
    await changeAmountFrom(fixedItem.id, MAR, 70000)
    expect(await amounts(MAR, [percentItem.id, fixedItem.id])).toEqual([100000, 50000])
    expect(await fixosPaid(MAR)).toBe(150000)
    expect(await amounts(APR, [percentItem.id, fixedItem.id])).toEqual([150000, 70000])
    expect(await fixosPaid(APR)).toBe(0)
  })

  it('undo makes the line follow the plan again', async () => {
    const { revenue, percentItem } = await setup()
    await changeAmountFrom(revenue.id, MAR, 2000000)
    await markPending({ month: MAR, recurringItemId: percentItem.id, entryId: null })
    expect(await amounts(MAR, [percentItem.id])).toEqual([200000])
  })
})

describe('linking an outflow to a debt (T16)', () => {
  const DEBT = 'debt-1'

  it('paying a linked recurring item creates a payment on the debt; undo removes it', async () => {
    seedChecking()
    const loan = await createRecurringItem(HOUSEHOLD, {
      kind: 'fixed',
      name: 'Financiamento',
      defaultAmountCents: 250000,
      startMonth: '2026-01-01',
      debtId: DEBT,
    })
    expect((await getMonth('2026-03-01'))[0]).toMatchObject({ debtId: DEBT })

    await markDone({ month: '2026-03-01', recurringItemId: loan.id, entryId: null })
    expect(transactions()).toEqual([
      expect.objectContaining({ amount_cents: -250000, type: 'expense', debt_id: DEBT, account_id: CHECKING.id }),
    ])

    await markPending({ month: '2026-03-01', recurringItemId: loan.id, entryId: null })
    expect(transactions()).toHaveLength(0)
  })

  it('an item without a debt creates a payment without one', async () => {
    seedChecking()
    const rent = await createRent()
    await markDone({ month: '2026-03-01', recurringItemId: rent.id, entryId: null })
    expect(transactions()[0]).toMatchObject({ debt_id: null })
  })

  it('a linked one-off outflow pays the debt too', async () => {
    seedChecking()
    const extra = await createOneOff(HOUSEHOLD, {
      month: '2026-03-01',
      kind: 'other_outflow',
      name: 'Amortização extra',
      amountCents: 500000,
      debtId: DEBT,
    })
    await markDone({ month: '2026-03-01', recurringItemId: null, entryId: extra.id })
    expect(transactions()[0]).toMatchObject({ amount_cents: -500000, debt_id: DEBT })
  })

  it('only outflows can be linked', async () => {
    await expect(
      createRecurringItem(HOUSEHOLD, { kind: 'personal_income', name: 'X', defaultAmountCents: 1, startMonth: '2026-01-01', debtId: DEBT }),
    ).rejects.toThrow('Only outflows')
    await expect(
      createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'business_cost', name: 'X', amountCents: 1, debtId: DEBT }),
    ).rejects.toThrow('Only outflows')
  })
})

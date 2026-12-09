import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { clearOverride, createOneOff, getMonth, markDone, markPending, overrideAmount, updateOneOffAmount } =
  await import('./monthEntries.ts')
const { changeAmountFrom, createRecurringItem, endRecurringItem } = await import('./recurring.ts')

// Fake values only.
const HOUSEHOLD = 'household-1'

beforeEach(() => {
  db.fake = createFakeSupabase({
    recurring_items: { end_month: null, is_owner_salary: false, category_id: null },
    month_entries: { recurring_item_id: null, name: null, amount_cents: null, status: 'pending', transaction_id: null },
  })
})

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
    })
    const second = await overrideAmount(rent.id, '2026-03-01', 125000)
    expect(second.id).toBe(first.id)
    expect(db.fake.tables.month_entries).toHaveLength(1)
    expect(await amountIn('2026-03-01')).toEqual([125000])
  })

  it('keeps the status when overriding a paid month', async () => {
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
    const rent = await createRent()
    const [march] = await getMonth('2026-03-01')
    const done = await markDone(march!)
    expect(done).toMatchObject({ recurringItemId: rent.id, month: '2026-03-01', status: 'done', transactionId: null, amountCents: null })

    expect((await getMonth('2026-03-01'))[0]).toMatchObject({ status: 'done', entryId: done.id, amountCents: 100000 })
    expect((await getMonth('2026-04-01'))[0]).toMatchObject({ status: 'pending', entryId: null })

    const [paidMarch] = await getMonth('2026-03-01')
    const undone = await markPending(paidMarch!)
    expect(undone).toMatchObject({ id: done.id, status: 'pending' })
    expect((await getMonth('2026-03-01'))[0]?.status).toBe('pending')
  })

  it('marks received without an existing entry via the recurring item (upsert)', async () => {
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
    const oneOff = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'other_outflow', name: 'X', amountCents: 1 })
    db.fake.failNext('boom', { table: 'month_entries', op: 'update' })
    await expect(markDone({ month: '2026-03-01', recurringItemId: null, entryId: oneOff.id })).rejects.toThrow(
      'Failed to update status: boom',
    )
  })
})

describe('markDone / markPending: income into checking (ADR-017)', () => {
  const CHECKING = { id: 'checking-1', household_id: HOUSEHOLD, type: 'checking', name: 'Conta', archived: false }

  function seedChecking() {
    db.fake.seed('accounts', [{ ...CHECKING, opening_balance_cents: 0, opening_date: '2026-01-01', goal_cents: null, bank: null }])
  }

  async function createSalary() {
    return createRecurringItem(HOUSEHOLD, {
      kind: 'business_cost',
      name: 'Pró-labore',
      defaultAmountCents: 100000,
      startMonth: '2026-01-01',
      isOwnerSalary: true,
    })
  }

  const transactions = () => db.fake.tables.transactions ?? []

  it("creates income in checking when the owner's salary is received, and removes it on undo", async () => {
    seedChecking()
    const salary = await createSalary()
    await changeAmountFrom(salary.id, '2026-03-01', 120000)

    const done = await markDone({ month: '2026-03-01', recurringItemId: salary.id, entryId: null })
    expect(transactions()).toEqual([
      expect.objectContaining({
        household_id: HOUSEHOLD,
        account_id: CHECKING.id,
        amount_cents: 120000,
        type: 'income',
        competence_month: '2026-03-01',
        description: 'Pró-labore',
        month_entry_id: done.id,
      }),
    ])
    expect(done).toMatchObject({ status: 'done', transactionId: transactions()[0]?.id })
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
    const salary = await createSalary()
    const ref = { month: '2026-03-01', recurringItemId: salary.id, entryId: null }
    await markDone(ref)
    await markDone(ref)
    expect(transactions()).toHaveLength(1)
  })

  it('creates no transaction for business revenue, other costs or a zero amount', async () => {
    seedChecking()
    const revenue = await createRecurringItem(HOUSEHOLD, { kind: 'business_revenue', name: 'Cliente', defaultAmountCents: 1000, startMonth: '2026-01-01' })
    const tax = await createRecurringItem(HOUSEHOLD, { kind: 'business_cost', name: 'Imposto', defaultAmountCents: 1000, startMonth: '2026-01-01' })
    const zero = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'personal_income', name: 'Zero', amountCents: 0 })
    await markDone({ month: '2026-03-01', recurringItemId: revenue.id, entryId: null })
    await markDone({ month: '2026-03-01', recurringItemId: tax.id, entryId: null })
    await markDone({ month: '2026-03-01', recurringItemId: null, entryId: zero.id })
    expect(transactions()).toHaveLength(0)
  })

  it('refuses without a checking account and leaves the item pending', async () => {
    const salary = await createSalary()
    await expect(markDone({ month: '2026-03-01', recurringItemId: salary.id, entryId: null })).rejects.toThrow(
      'no checking account',
    )
    expect((await getMonth('2026-03-01'))[0]?.status).toBe('pending')
  })

  it('deletes the income again when the entry cannot be marked done', async () => {
    seedChecking()
    const refund = await createOneOff(HOUSEHOLD, { month: '2026-03-01', kind: 'personal_income', name: 'Reembolso', amountCents: 5000 })
    db.fake.failNext('boom', { table: 'month_entries', op: 'update' })
    await expect(markDone({ month: '2026-03-01', recurringItemId: null, entryId: refund.id })).rejects.toThrow('boom')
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
  it('lets the month follow the amount change again, keeping the status', async () => {
    const rent = await createRent()
    await overrideAmount(rent.id, '2026-03-01', 120000)
    await markDone({ month: '2026-03-01', recurringItemId: rent.id, entryId: null })
    await changeAmountFrom(rent.id, '2026-03-01', 130000)
    expect(await amountIn('2026-03-01')).toEqual([120000])

    await clearOverride(rent.id, '2026-03-01')
    expect((await getMonth('2026-03-01'))[0]).toMatchObject({ amountCents: 130000, amountSource: 'amount_change', status: 'done' })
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

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { changeAmountFrom, createRecurringItem, endRecurringItem, getRecurringItem, updateRecurringItem } = await import(
  './recurring.ts'
)
const { getMonth } = await import('./monthEntries.ts')

// Fake values only.
const HOUSEHOLD = 'household-1'

beforeEach(() => {
  db.fake = createFakeSupabase({
    recurring_items: { end_month: null, is_owner_salary: false, category_id: null },
    month_entries: { recurring_item_id: null, name: null, amount_cents: null, status: 'pending', transaction_id: null },
  })
})

function createRent() {
  return createRecurringItem(HOUSEHOLD, {
    kind: 'fixed',
    name: ' Aluguel ',
    defaultAmountCents: 100000,
    startMonth: '2026-01-01',
  })
}

async function amountIn(month: string) {
  return (await getMonth(month)).map((item) => item.amountCents)
}

describe('createRecurringItem', () => {
  it('inserts the item and returns it in camelCase', async () => {
    const item = await createRent()
    expect(item).toEqual({
      id: expect.any(String),
      householdId: HOUSEHOLD,
      kind: 'fixed',
      name: 'Aluguel',
      defaultAmountCents: 100000,
      startMonth: '2026-01-01',
      endMonth: null,
      isOwnerSalary: false,
      categoryId: null,
    })
    expect(db.fake.tables.recurring_items).toHaveLength(1)
  })

  it('accepts an end month, an owner-salary business cost and a category', async () => {
    const item = await createRecurringItem(HOUSEHOLD, {
      kind: 'business_cost',
      name: 'Pró-labore',
      defaultAmountCents: 50000,
      startMonth: '2026-01-01',
      endMonth: '2026-12-01',
      isOwnerSalary: true,
      categoryId: 'cat-1',
    })
    expect(item).toMatchObject({ endMonth: '2026-12-01', isOwnerSalary: true, categoryId: 'cat-1' })
  })

  it.each([
    ['an invalid start month', { startMonth: '2026-01-15' }, 'Invalid month'],
    ['an invalid end month', { endMonth: '2026-13-01' }, 'Invalid month'],
    ['an end before the start', { endMonth: '2025-12-01' }, 'before start'],
    ['a negative amount', { defaultAmountCents: -1 }, 'Invalid amount'],
    ['a fractional amount', { defaultAmountCents: 10.5 }, 'Invalid amount'],
    ['a blank name', { name: '  ' }, 'Name is required'],
    ['owner salary on a non-business-cost', { isOwnerSalary: true }, "owner's salary"],
  ])('rejects %s', async (_label, override, message) => {
    const input = { kind: 'fixed' as const, name: 'Aluguel', defaultAmountCents: 100000, startMonth: '2026-01-01', ...override }
    await expect(createRecurringItem(HOUSEHOLD, input)).rejects.toThrow(message)
    expect(db.fake.tables.recurring_items ?? []).toHaveLength(0)
  })

  it('throws on a database error', async () => {
    db.fake.failNext('boom')
    await expect(createRent()).rejects.toThrow('Failed to create recurring item: boom')
  })
})

describe('getRecurringItem', () => {
  it('throws when the item is not found', async () => {
    await expect(getRecurringItem('missing')).rejects.toThrow('Failed to load recurring item')
  })
})

describe('updateRecurringItem', () => {
  it('edits name and category', async () => {
    const { id } = await createRent()
    const edited = await updateRecurringItem(id, { name: ' Aluguel novo ', categoryId: 'cat-2' })
    expect(edited).toMatchObject({ name: 'Aluguel novo', categoryId: 'cat-2', defaultAmountCents: 100000 })
  })

  it('sets the owner-salary flag only on a business cost', async () => {
    const { id } = await createRent()
    await expect(updateRecurringItem(id, { isOwnerSalary: true })).rejects.toThrow("owner's salary")
    const cost = await createRecurringItem(HOUSEHOLD, {
      kind: 'business_cost',
      name: 'Pró-labore',
      defaultAmountCents: 50000,
      startMonth: '2026-01-01',
    })
    expect((await updateRecurringItem(cost.id, { isOwnerSalary: true })).isOwnerSalary).toBe(true)
    expect((await updateRecurringItem(cost.id, { isOwnerSalary: false })).isOwnerSalary).toBe(false)
  })

  it('returns the item unchanged when there is nothing to edit', async () => {
    const item = await createRent()
    expect(await updateRecurringItem(item.id, {})).toEqual(item)
    expect(db.fake.calls.filter((call) => call.op === 'update')).toHaveLength(0)
  })

  it('rejects a blank name', async () => {
    const { id } = await createRent()
    await expect(updateRecurringItem(id, { name: ' ' })).rejects.toThrow('Name is required')
  })

  it('throws on a database error', async () => {
    const { id } = await createRent()
    db.fake.failNext('boom')
    await expect(updateRecurringItem(id, { name: 'x' })).rejects.toThrow('Failed to update recurring item: boom')
  })
})

describe('changeAmountFrom', () => {
  it('applies from the month on and not before', async () => {
    const { id } = await createRent()
    const change = await changeAmountFrom(id, '2026-06-01', 130000)
    expect(change).toEqual({ id: expect.any(String), recurringItemId: id, fromMonth: '2026-06-01', amountCents: 130000 })
    expect(await amountIn('2026-05-01')).toEqual([100000])
    expect(await amountIn('2026-06-01')).toEqual([130000])
    expect(await amountIn('2027-02-01')).toEqual([130000])
  })

  it('inserts a new row and never updates earlier changes', async () => {
    const { id } = await createRent()
    await changeAmountFrom(id, '2026-03-01', 110000)
    await changeAmountFrom(id, '2026-06-01', 130000)
    expect(db.fake.tables.recurring_amounts).toHaveLength(2)
    expect(db.fake.tables.recurring_amounts?.[0]).toMatchObject({ from_month: '2026-03-01', amount_cents: 110000 })
    expect(await amountIn('2026-04-01')).toEqual([110000])
    expect(await amountIn('2026-07-01')).toEqual([130000])
  })

  it('replaces a change that starts in the same month', async () => {
    const { id } = await createRent()
    await changeAmountFrom(id, '2026-06-01', 130000)
    await changeAmountFrom(id, '2026-06-01', 125000)
    expect(db.fake.tables.recurring_amounts).toHaveLength(1)
    expect(await amountIn('2026-06-01')).toEqual([125000])
  })

  it('rejects a month where the item does not appear', async () => {
    const { id } = await createRent()
    await expect(changeAmountFrom(id, '2025-12-01', 1)).rejects.toThrow('does not appear')
  })

  it('validates month and amount', async () => {
    const { id } = await createRent()
    await expect(changeAmountFrom(id, '2026-06-02', 1)).rejects.toThrow('Invalid month')
    await expect(changeAmountFrom(id, '2026-06-01', -5)).rejects.toThrow('Invalid amount')
  })

  it('throws on a database error', async () => {
    const { id } = await createRent()
    db.fake.failNext('boom', { op: 'upsert' })
    await expect(changeAmountFrom(id, '2026-06-01', 1)).rejects.toThrow('Failed to change amount: boom')
  })
})

describe('endRecurringItem', () => {
  it('ends from the month on: last month is the one before; past months unchanged', async () => {
    const { id } = await createRent()
    const ended = await endRecurringItem(id, '2026-10-01')
    expect(ended.endMonth).toBe('2026-09-01')
    expect(await amountIn('2026-09-01')).toEqual([100000])
    expect(await amountIn('2026-10-01')).toEqual([])
    expect(await amountIn('2026-01-01')).toEqual([100000])
  })

  it('only shortens: a later end is a no-op', async () => {
    const { id } = await createRent()
    await endRecurringItem(id, '2026-10-01')
    const again = await endRecurringItem(id, '2026-12-01')
    expect(again.endMonth).toBe('2026-09-01')
    expect(await amountIn('2026-10-01')).toEqual([])
  })

  it('can bring an end earlier', async () => {
    const { id } = await createRent()
    await endRecurringItem(id, '2026-10-01')
    expect((await endRecurringItem(id, '2026-05-01')).endMonth).toBe('2026-04-01')
  })

  it('rejects ending on or before the start month', async () => {
    const { id } = await createRent()
    await expect(endRecurringItem(id, '2026-01-01')).rejects.toThrow('can only end after')
    await expect(endRecurringItem(id, '2025-06-01')).rejects.toThrow('can only end after')
  })

  it('validates the month', async () => {
    const { id } = await createRent()
    await expect(endRecurringItem(id, '2026-10')).rejects.toThrow('Invalid month')
  })

  it('throws on a database error', async () => {
    const { id } = await createRent()
    db.fake.failNext('boom', { op: 'update' })
    await expect(endRecurringItem(id, '2026-10-01')).rejects.toThrow('Failed to end recurring item: boom')
  })
})

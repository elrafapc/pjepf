import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BudgetGroup } from '../domain/budget.ts'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const {
  archiveBudgetGroup,
  createBudgetGroup,
  getBudgetMonth,
  getMonthValues,
  listBudgetGroups,
  listItemGroups,
  renameBudgetGroup,
  resetMonthValues,
  saveGroupDefaults,
  saveMonthValues,
} = await import('./budget.ts')

// Fake values only.
const HOUSEHOLD = 'household-1'
const MONTH = '2026-12-01'

const FIXOS: BudgetGroup = { id: 'g-fixos', name: 'Fixos', kind: 'items', defaultValue: { type: 'percent', value: 3060 }, sort: 1, archived: false }
const DIA: BudgetGroup = { id: 'g-dia', name: 'Dia a dia', kind: 'daily', defaultValue: { type: 'amount', value: 600_000 }, sort: 3, archived: false }
const POUPANCA: BudgetGroup = { id: 'g-poupanca', name: 'Poupança', kind: 'savings', defaultValue: { type: 'percent', value: 3520 }, sort: 4, archived: false }

function seedGroups() {
  // Out of order on purpose: the list comes back by sort.
  db.fake.seed(
    'budget_groups',
    [POUPANCA, FIXOS, DIA].map((group) => ({
      id: group.id,
      household_id: HOUSEHOLD,
      name: group.name,
      kind: group.kind,
      default_type: group.defaultValue.type,
      default_value: group.defaultValue.value,
      sort: group.sort,
      archived: false,
    })),
  )
}

beforeEach(() => {
  db.fake = createFakeSupabase({
    budget_groups: { archived: false },
    transactions: {
      category_id: null,
      description: null,
      transfer_group: null,
      month_entry_id: null,
      invoice_month: null,
      purchase_group: null,
    },
  })
})

describe('budget groups', () => {
  it('lists every group by sort, archived ones too; item groups only the active items', async () => {
    seedGroups()
    db.fake.seed('budget_groups', [
      { id: 'g-velho', household_id: HOUSEHOLD, name: 'Velho', kind: 'items', default_type: 'percent', default_value: 0, sort: 9, archived: true },
    ])
    expect((await listBudgetGroups()).map((group) => group.id)).toEqual(['g-fixos', 'g-dia', 'g-poupanca', 'g-velho'])
    expect(await listItemGroups()).toEqual([FIXOS])
  })

  it('creates a custom group of items after the others', async () => {
    seedGroups()
    const escola = await createBudgetGroup(HOUSEHOLD, { name: ' Escola ', defaultValue: { type: 'amount', value: 50_000 } })
    expect(escola).toMatchObject({ name: 'Escola', kind: 'items', sort: 5, archived: false, defaultValue: { type: 'amount', value: 50_000 } })
    await expect(createBudgetGroup(HOUSEHOLD, { name: ' ', defaultValue: { type: 'percent', value: 0 } })).rejects.toThrow('Name is required')
  })

  it('refuses a percent with two decimals or above 100%', async () => {
    await expect(createBudgetGroup(HOUSEHOLD, { name: 'X', defaultValue: { type: 'percent', value: 1255 } })).rejects.toThrow('Invalid budget value')
    await expect(saveGroupDefaults([{ groupId: 'g-fixos', value: { type: 'percent', value: 10_010 } }])).rejects.toThrow('Invalid budget value')
    await expect(saveGroupDefaults([{ groupId: 'g-fixos', value: { type: 'amount', value: -1 } }])).rejects.toThrow('Invalid budget value')
    expect(db.fake.calls).toHaveLength(0)
  })

  it('renames, and archives only groups of items', async () => {
    seedGroups()
    expect(await renameBudgetGroup('g-fixos', 'Contas')).toMatchObject({ name: 'Contas' })
    await archiveBudgetGroup('g-fixos')
    expect(db.fake.tables.budget_groups?.find((row) => row.id === 'g-fixos')?.archived).toBe(true)
    await expect(archiveBudgetGroup('g-dia')).rejects.toThrow("can't be archived")
    await expect(archiveBudgetGroup('g-poupanca')).rejects.toThrow("can't be archived")
  })

  it('saves each default as % or R$', async () => {
    seedGroups()
    await saveGroupDefaults([
      { groupId: 'g-fixos', value: { type: 'amount', value: 900_000 } },
      { groupId: 'g-dia', value: { type: 'percent', value: 2000 } },
    ])
    const groups = await listBudgetGroups()
    expect(groups.find((g) => g.id === 'g-fixos')?.defaultValue).toEqual({ type: 'amount', value: 900_000 })
    expect(groups.find((g) => g.id === 'g-dia')?.defaultValue).toEqual({ type: 'percent', value: 2000 })
  })
})

describe('month values', () => {
  it('saves the month in one upsert, changes that month only and can be reset', async () => {
    seedGroups()
    const values = [
      { groupId: 'g-fixos', value: { type: 'percent' as const, value: 3200 } },
      { groupId: 'g-poupanca', value: { type: 'amount' as const, value: 979_841 } },
    ]
    await saveMonthValues(HOUSEHOLD, MONTH, values)
    expect(db.fake.calls.filter((call) => call.op === 'upsert')).toHaveLength(1)
    expect(await getMonthValues(MONTH)).toEqual(values)
    expect(await getMonthValues('2026-11-01')).toEqual([])

    // Saving again replaces the rows instead of adding more.
    await saveMonthValues(HOUSEHOLD, MONTH, [{ groupId: 'g-fixos', value: { type: 'percent', value: 3000 } }])
    expect(db.fake.tables.budget_month_values).toHaveLength(2)

    await resetMonthValues(MONTH)
    expect(await getMonthValues(MONTH)).toEqual([])
  })

  it('throws on error', async () => {
    db.fake.failNext('boom', { table: 'budget_month_values', op: 'upsert' })
    await expect(saveMonthValues(HOUSEHOLD, MONTH, [])).rejects.toThrow("Failed to save the month's budget: boom")
  })
})

describe('getBudgetMonth', () => {
  const account = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
    id,
    household_id: HOUSEHOLD,
    type,
    name: id,
    bank: null,
    opening_balance_cents: 0,
    opening_date: '2026-01-01',
    goal_cents: null,
    closing_day: null,
    due_day: null,
    archived: false,
    ...extra,
  })
  const tx = (values: Record<string, unknown>) => ({
    household_id: HOUSEHOLD,
    date: '2026-12-05',
    competence_month: MONTH,
    type: 'expense',
    ...values,
  })

  it('reads balance, daily spending, savings deposits and card statements of the month', async () => {
    db.fake.seed('accounts', [
      account('checking-1', 'checking', { opening_balance_cents: 500_000 }),
      account('box-1', 'savings'),
      account('card-1', 'card', { closing_day: 5, due_day: 12 }),
      account('card-old', 'card', { closing_day: 5, due_day: 12, archived: true }),
    ])
    db.fake.seed('transactions', [
      tx({ account_id: 'checking-1', amount_cents: -30_000, category_id: 'cat-1' }),
      tx({ account_id: 'checking-1', amount_cents: -100_000, month_entry_id: 'entry-1' }),
      tx({ account_id: 'checking-1', amount_cents: -50_000, type: 'transfer', transfer_group: 'g1' }),
      tx({ account_id: 'box-1', amount_cents: 50_000, type: 'transfer', transfer_group: 'g1' }),
      tx({ account_id: 'checking-1', amount_cents: -20_000, category_id: 'cat-1', date: '2026-11-20', competence_month: '2026-11-01' }),
      tx({ account_id: 'card-1', amount_cents: -80_000, category_id: 'cat-1', invoice_month: MONTH, date: '2026-11-10', competence_month: '2026-11-01' }),
      tx({ account_id: 'card-old', amount_cents: -70_000, category_id: 'cat-1', invoice_month: MONTH, date: '2026-11-10', competence_month: '2026-11-01' }),
    ])
    seedGroups()
    db.fake.seed('budget_month_values', [
      { household_id: HOUSEHOLD, month: MONTH, budget_group_id: 'g-dia', value_type: 'amount', value: 300_000 },
    ])

    expect(await getBudgetMonth(MONTH)).toEqual({
      groups: [FIXOS, DIA, POUPANCA],
      monthValues: [{ groupId: 'g-dia', value: { type: 'amount', value: 300_000 } }],
      // 5,000 − 300 − 1,000 − 500 − 200 (November daily still counts in the balance)
      checkingBalanceCents: 300_000,
      dailySpentCents: 30_000,
      savingsTransferredCents: 50_000,
      cards: { totalCents: 80_000, paidCents: 0, remainingCents: 80_000 },
    })
  })

  it('works without accounts: no balance and nothing spent', async () => {
    expect(await getBudgetMonth(MONTH)).toMatchObject({
      groups: [],
      monthValues: [],
      checkingBalanceCents: null,
      dailySpentCents: 0,
      savingsTransferredCents: 0,
      cards: { totalCents: 0, paidCents: 0, remainingCents: 0 },
    })
  })
})

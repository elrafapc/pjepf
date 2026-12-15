import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { archiveCategory, createCategory, DuplicateCategoryError, getCategoryUsage, listCategories, renameCategory, setCategoryNecessity, unarchiveCategory } =
  await import('./categories.ts')

// Fake values only.
const HOUSEHOLD = 'household-1'

beforeEach(() => {
  db.fake = createFakeSupabase({ categories: { icon: null, archived: false, necessity: 'unclassified' } })
})

describe('categories', () => {
  it('creates, lists in order, renames and trims names', async () => {
    const market = await createCategory(HOUSEHOLD, ' Supermercado ')
    await createCategory(HOUSEHOLD, 'Farmácia')
    expect(market).toEqual({ id: market.id, householdId: HOUSEHOLD, name: 'Supermercado', icon: null, archived: false, necessity: 'unclassified' })

    await renameCategory(market.id, ' Mercado ')
    expect((await listCategories()).map((category) => category.name)).toEqual(['Mercado', 'Farmácia'])
  })

  it('archives (hidden by default) and unarchives', async () => {
    const leisure = await createCategory(HOUSEHOLD, 'Lazer')
    await createCategory(HOUSEHOLD, 'Casa')
    expect(await archiveCategory(leisure.id)).toMatchObject({ archived: true })
    expect((await listCategories()).map((category) => category.name)).toEqual(['Casa'])
    expect((await listCategories({ includeArchived: true })).map((category) => category.name)).toEqual(['Lazer', 'Casa'])
    expect(await unarchiveCategory(leisure.id)).toMatchObject({ archived: false })
    expect(await listCategories()).toHaveLength(2)
  })

  it('classifies a category and refuses an unknown value', async () => {
    const leisure = await createCategory(HOUSEHOLD, 'Lazer')
    expect(await setCategoryNecessity(leisure.id, 'superfluous')).toMatchObject({ necessity: 'superfluous' })
    expect((await listCategories())[0]).toMatchObject({ necessity: 'superfluous' })
    expect(await setCategoryNecessity(leisure.id, 'unclassified')).toMatchObject({ necessity: 'unclassified' })
    await expect(setCategoryNecessity(leisure.id, 'maybe' as never)).rejects.toThrow('Invalid necessity')
    db.fake.failNext('boom')
    await expect(setCategoryNecessity(leisure.id, 'essential')).rejects.toThrow('Failed to update category: boom')
  })

  it('requires a name', async () => {
    await expect(createCategory(HOUSEHOLD, '  ')).rejects.toThrow('Name is required')
    await expect(renameCategory('category-1', '')).rejects.toThrow('Name is required')
  })

  it('reports a duplicate name as DuplicateCategoryError', async () => {
    db.fake.failNext('duplicate key', { table: 'categories', op: 'insert', code: '23505' })
    await expect(createCategory(HOUSEHOLD, 'Casa')).rejects.toBeInstanceOf(DuplicateCategoryError)
    const home = await createCategory(HOUSEHOLD, 'Lar')
    db.fake.failNext('duplicate key', { table: 'categories', op: 'update', code: '23505' })
    await expect(renameCategory(home.id, 'Casa')).rejects.toBeInstanceOf(DuplicateCategoryError)
  })

  it('reports other database errors', async () => {
    db.fake.failNext('boom')
    await expect(listCategories()).rejects.toThrow('Failed to load categories: boom')
    db.fake.failNext('boom')
    await expect(createCategory(HOUSEHOLD, 'Casa')).rejects.toThrow('Failed to create category: boom')
    db.fake.failNext('boom')
    await expect(archiveCategory('category-1')).rejects.toThrow('Failed to update category: boom')
  })
})

describe('getCategoryUsage', () => {
  it('counts expenses per category since a date', async () => {
    db.fake.seed('transactions', [
      { type: 'expense', category_id: 'a', date: '2026-12-01' },
      { type: 'expense', category_id: 'a', date: '2026-12-05' },
      { type: 'expense', category_id: 'b', date: '2026-11-20' },
      { type: 'expense', category_id: null, date: '2026-12-05' },
      { type: 'expense', category_id: 'c', date: '2026-08-01' },
      { type: 'income', category_id: 'd', date: '2026-12-05' },
    ])
    expect(await getCategoryUsage('2026-09-10')).toEqual(new Map([['a', 2], ['b', 1]]))
    expect(db.fake.calls.at(-1)?.filters).toEqual([
      'type=expense',
      'date>=2026-09-10',
      'or(installment_number.is.null,installment_number.eq.1)',
    ])
  })

  it('counts a card purchase once, not once per installment', async () => {
    db.fake.seed('transactions', [
      { type: 'expense', category_id: 'a', date: '2026-12-06', installment_number: 1 },
      { type: 'expense', category_id: 'a', date: '2026-12-06', installment_number: 2 },
      { type: 'expense', category_id: 'a', date: '2026-12-06', installment_number: 3 },
      { type: 'expense', category_id: 'b', date: '2026-12-06', installment_number: null },
    ])
    expect(await getCategoryUsage('2026-12-01')).toEqual(new Map([['a', 1], ['b', 1]]))
  })

  it('reports errors', async () => {
    db.fake.failNext('boom')
    await expect(getCategoryUsage('2026-09-10')).rejects.toThrow('Failed to load category usage: boom')
  })
})

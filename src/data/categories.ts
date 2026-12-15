// Categories shared by daily spending and card purchases (T11). The defaults come from
// migration 0004; after that they are the household's own: created, renamed and archived here.
// A used category is archived, never deleted, so past transactions keep it.

import { countUsage } from '../domain/daily.ts'
import { isNecessity, type Necessity } from '../domain/necessity.ts'
import { getClient } from './client.ts'
import type { CategoryRow } from './types.ts'

export type Category = {
  id: string
  householdId: string
  name: string
  icon: string | null
  archived: boolean
  /** Essential, superfluous or not yet classified (0021, ADR-059). */
  necessity: Necessity
}

/** Thrown when the household already has a category with that name (case ignored). */
export class DuplicateCategoryError extends Error {
  constructor(name: string) {
    super(`A category named "${name}" already exists`)
    this.name = 'DuplicateCategoryError'
  }
}

const COLUMNS = 'id, household_id, name, icon, archived, necessity, created_at'
const UNIQUE_VIOLATION = '23505'

function toCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    householdId: row.household_id,
    name: row.name,
    icon: row.icon,
    archived: row.archived,
    necessity: isNecessity(row.necessity) ? row.necessity : 'unclassified',
  }
}

function cleanName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Name is required')
  return trimmed
}

type DbError = { message: string; code?: string }

function fail(action: string, error: DbError, name?: string): never {
  if (name !== undefined && error.code === UNIQUE_VIOLATION) throw new DuplicateCategoryError(name)
  throw new Error(`Failed to ${action}: ${error.message}`)
}

/** The household's categories (RLS) in their order; archived ones only when asked. */
export async function listCategories({ includeArchived = false } = {}): Promise<Category[]> {
  let query = getClient().from('categories').select(COLUMNS)
  if (!includeArchived) query = query.eq('archived', false)
  const { data, error } = await query.order('created_at')
  if (error) fail('load categories', error)
  return ((data ?? []) as CategoryRow[]).map(toCategory)
}

export async function createCategory(householdId: string, name: string): Promise<Category> {
  const clean = cleanName(name)
  const { data, error } = await getClient()
    .from('categories')
    .insert({ household_id: householdId, name: clean })
    .select(COLUMNS)
    .single<CategoryRow>()
  if (error) fail('create category', error, clean)
  return toCategory(data)
}

async function updateCategory(id: string, patch: Partial<CategoryRow>, name?: string): Promise<Category> {
  const { data, error } = await getClient()
    .from('categories')
    .update(patch)
    .eq('id', id)
    .select(COLUMNS)
    .single<CategoryRow>()
  if (error) fail('update category', error, name)
  return toCategory(data)
}

export async function renameCategory(id: string, name: string): Promise<Category> {
  const clean = cleanName(name)
  return updateCategory(id, { name: clean }, clean)
}

/** Hides the category from new spending; past transactions keep it. */
export async function archiveCategory(id: string): Promise<Category> {
  return updateCategory(id, { archived: true })
}

export async function unarchiveCategory(id: string): Promise<Category> {
  return updateCategory(id, { archived: false })
}

/** Classifies the category for "Onde economizar" (ADR-059). */
export async function setCategoryNecessity(id: string, necessity: Necessity): Promise<Category> {
  if (!isNecessity(necessity)) throw new Error(`Invalid necessity: ${necessity}`)
  return updateCategory(id, { necessity })
}

/**
 * How many expenses used each category since a date ('YYYY-MM-DD'), for "most used first". A card
 * purchase counts once, by its first installment.
 */
export async function getCategoryUsage(since: string): Promise<Map<string, number>> {
  const { data, error } = await getClient()
    .from('transactions')
    .select('category_id')
    .eq('type', 'expense')
    .gte('date', since)
    .or('installment_number.is.null,installment_number.eq.1')
  if (error) fail('load category usage', error)
  return countUsage(((data ?? []) as { category_id: string | null }[]).map((row) => row.category_id))
}

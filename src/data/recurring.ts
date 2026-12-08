// Recurring items and their "from month X on" amount changes (ADR-006).
// Nothing here rewrites the past: amounts change by inserting a recurring_amounts row from a
// month on, and ending an item only moves its end month.

import { addMonths, compareMonths, isBetween, isMonth, type Month } from '../domain/month.ts'
import { getClient } from './client.ts'
import type { ItemKind, RecurringAmountRow, RecurringItemRow } from './types.ts'

export type RecurringItem = {
  id: string
  householdId: string
  kind: ItemKind
  name: string
  defaultAmountCents: number
  startMonth: Month
  /** Last month the item appears in (inclusive); null = no end. */
  endMonth: Month | null
  isOwnerSalary: boolean
  categoryId: string | null
}

export type RecurringAmount = {
  id: string
  recurringItemId: string
  fromMonth: Month
  amountCents: number
}

export type NewRecurringItem = {
  kind: ItemKind
  name: string
  defaultAmountCents: number
  startMonth: Month
  endMonth?: Month | null
  isOwnerSalary?: boolean
  categoryId?: string | null
}

/**
 * Fields that may be edited in place. Amount, start and end are not here on purpose: changing
 * them would change past months. Use changeAmountFrom and endRecurringItem instead.
 */
export type RecurringItemEdit = {
  name?: string
  categoryId?: string | null
  isOwnerSalary?: boolean
}

export const ITEM_COLUMNS =
  'id, household_id, kind, name, default_amount_cents, start_month, end_month, is_owner_salary, category_id, created_at'
export const AMOUNT_COLUMNS = 'id, household_id, recurring_item_id, from_month, amount_cents, created_at'

export function toRecurringItem(row: RecurringItemRow): RecurringItem {
  return {
    id: row.id,
    householdId: row.household_id,
    kind: row.kind,
    name: row.name,
    defaultAmountCents: Number(row.default_amount_cents),
    startMonth: row.start_month,
    endMonth: row.end_month,
    isOwnerSalary: row.is_owner_salary,
    categoryId: row.category_id,
  }
}

function toRecurringAmount(row: RecurringAmountRow): RecurringAmount {
  return {
    id: row.id,
    recurringItemId: row.recurring_item_id,
    fromMonth: row.from_month,
    amountCents: Number(row.amount_cents),
  }
}

export function assertMonth(value: string): void {
  if (!isMonth(value)) throw new Error(`Invalid month: "${value}" (expected YYYY-MM-01)`)
}

export function assertCents(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Invalid amount: ${value} (expected non-negative integer cents)`)
  }
}

function cleanName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Name is required')
  return trimmed
}

/** Throws unless the item appears in the month. */
export function assertActive(item: RecurringItem, month: Month): void {
  if (!isBetween(month, item.startMonth, item.endMonth)) {
    throw new Error(`"${item.name}" does not appear in ${month}`)
  }
}

export async function createRecurringItem(householdId: string, input: NewRecurringItem): Promise<RecurringItem> {
  assertMonth(input.startMonth)
  if (input.endMonth != null) {
    assertMonth(input.endMonth)
    if (compareMonths(input.endMonth, input.startMonth) < 0) throw new Error('End month is before start month')
  }
  assertCents(input.defaultAmountCents)
  const isOwnerSalary = input.isOwnerSalary ?? false
  if (isOwnerSalary && input.kind !== 'business_cost') {
    throw new Error("Only a business cost can be the owner's salary")
  }
  const { data, error } = await getClient()
    .from('recurring_items')
    .insert({
      household_id: householdId,
      kind: input.kind,
      name: cleanName(input.name),
      default_amount_cents: input.defaultAmountCents,
      start_month: input.startMonth,
      end_month: input.endMonth ?? null,
      is_owner_salary: isOwnerSalary,
      category_id: input.categoryId ?? null,
    })
    .select(ITEM_COLUMNS)
    .single<RecurringItemRow>()
  if (error) throw new Error(`Failed to create recurring item: ${error.message}`)
  return toRecurringItem(data)
}

export async function getRecurringItem(id: string): Promise<RecurringItem> {
  const { data, error } = await getClient()
    .from('recurring_items')
    .select(ITEM_COLUMNS)
    .eq('id', id)
    .single<RecurringItemRow>()
  if (error) throw new Error(`Failed to load recurring item: ${error.message}`)
  return toRecurringItem(data)
}

export async function updateRecurringItem(id: string, edit: RecurringItemEdit): Promise<RecurringItem> {
  const patch: Partial<RecurringItemRow> = {}
  if (edit.name !== undefined) patch.name = cleanName(edit.name)
  if (edit.categoryId !== undefined) patch.category_id = edit.categoryId
  if (edit.isOwnerSalary !== undefined) {
    if (edit.isOwnerSalary && (await getRecurringItem(id)).kind !== 'business_cost') {
      throw new Error("Only a business cost can be the owner's salary")
    }
    patch.is_owner_salary = edit.isOwnerSalary
  }
  if (Object.keys(patch).length === 0) return getRecurringItem(id)
  const { data, error } = await getClient()
    .from('recurring_items')
    .update(patch)
    .eq('id', id)
    .select(ITEM_COLUMNS)
    .single<RecurringItemRow>()
  if (error) throw new Error(`Failed to update recurring item: ${error.message}`)
  return toRecurringItem(data)
}

/**
 * Sets the amount from fromMonth on (until the next later change, which is kept). Earlier
 * months are untouched: this only inserts, or replaces the change that starts in fromMonth.
 */
export async function changeAmountFrom(itemId: string, fromMonth: Month, amountCents: number): Promise<RecurringAmount> {
  assertMonth(fromMonth)
  assertCents(amountCents)
  const item = await getRecurringItem(itemId)
  assertActive(item, fromMonth)
  const { data, error } = await getClient()
    .from('recurring_amounts')
    .upsert(
      {
        household_id: item.householdId,
        recurring_item_id: item.id,
        from_month: fromMonth,
        amount_cents: amountCents,
      },
      { onConflict: 'recurring_item_id,from_month' },
    )
    .select(AMOUNT_COLUMNS)
    .single<RecurringAmountRow>()
  if (error) throw new Error(`Failed to change amount: ${error.message}`)
  return toRecurringAmount(data)
}

/**
 * The item no longer appears from fromMonth on: its last month becomes the month before.
 * Only ever shortens the item, so no past month changes; fromMonth must be after the start
 * month (an item cannot end before it begins).
 */
export async function endRecurringItem(itemId: string, fromMonth: Month): Promise<RecurringItem> {
  assertMonth(fromMonth)
  const item = await getRecurringItem(itemId)
  if (compareMonths(fromMonth, item.startMonth) <= 0) {
    throw new Error(`"${item.name}" starts in ${item.startMonth}; it can only end after that`)
  }
  const lastMonth = addMonths(fromMonth, -1)
  if (item.endMonth !== null && compareMonths(item.endMonth, lastMonth) <= 0) return item
  const { data, error } = await getClient()
    .from('recurring_items')
    .update({ end_month: lastMonth })
    .eq('id', itemId)
    .select(ITEM_COLUMNS)
    .single<RecurringItemRow>()
  if (error) throw new Error(`Failed to end recurring item: ${error.message}`)
  return toRecurringItem(data)
}

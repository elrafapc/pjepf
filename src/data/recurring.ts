// Recurring items and their "from month X on" amount changes (ADR-006).
// Nothing here rewrites the past: amounts change by inserting a recurring_amounts row from a
// month on, and ending an item only moves its end month.
// Percent items (ADR-026) store a percent and a base; their percent changes from a month on the
// same way. Amount type and base are fixed at creation.

import { addMonths, compareMonths, isBetween, isMonth, type Month } from '../domain/month.ts'
import { allowedBases, isValidPercent } from '../domain/percent.ts'
import { getClient } from './client.ts'
import type {
  AmountType,
  ItemKind,
  PercentBase,
  RecurringAmountRow,
  RecurringItemRow,
} from './types.ts'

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
  /** Personal income only: a salary, part of renda pessoal (ADR-050). */
  isSalary: boolean
  categoryId: string | null
  amountType: AmountType
  /** Basis points (1000 = 10%); percent items only. */
  percent: number | null
  base: PercentBase | null
  /** Outflows only; null = the kind's default group (ADR-030). */
  budgetGroupId: string | null
  /** Outflows only: paying the item is a payment on this debt (T16). */
  debtId: string | null
}

/** A change from a month on: an amount (fixed items) or a percent (percent items). */
export type RecurringAmount = {
  id: string
  recurringItemId: string
  fromMonth: Month
  amountCents: number | null
  percent: number | null
}

export type NewRecurringItem = {
  kind: ItemKind
  name: string
  defaultAmountCents: number
  startMonth: Month
  endMonth?: Month | null
  isOwnerSalary?: boolean
  /** Personal income only (ADR-050). */
  isSalary?: boolean
  categoryId?: string | null
  /** Omitted = fixed. A percent item needs percent and base; its default amount is ignored. */
  amountType?: AmountType
  percent?: number | null
  base?: PercentBase | null
  /** Outflows only; omitted = the kind's default group (ADR-030). */
  budgetGroupId?: string | null
  /** Outflows only; paying the item records a payment on this debt (T16). */
  debtId?: string | null
  /** Outflows only; day of the month it is due (1–31). */
  dueDay?: number | null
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
  'id, household_id, kind, name, default_amount_cents, start_month, end_month, is_owner_salary, is_salary, category_id, amount_type, percent, base, budget_group_id, debt_id, due_day, created_by, created_at'
export const AMOUNT_COLUMNS = 'id, household_id, recurring_item_id, from_month, amount_cents, percent, created_at'

/** Database row → buildMonth input: bigint columns as numbers. */
export function itemInput(row: RecurringItemRow) {
  return {
    ...row,
    default_amount_cents: Number(row.default_amount_cents),
    is_salary: row.is_salary ?? false,
    amount_type: row.amount_type ?? 'fixed',
    percent: row.percent ?? null,
    base: row.base ?? null,
    budget_group_id: row.budget_group_id ?? null,
    debt_id: row.debt_id ?? null,
  }
}

export function amountInput(row: RecurringAmountRow) {
  return {
    ...row,
    amount_cents: row.amount_cents == null ? null : Number(row.amount_cents),
    percent: row.percent ?? null,
  }
}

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
    isSalary: row.is_salary ?? false,
    categoryId: row.category_id,
    amountType: row.amount_type ?? 'fixed',
    percent: row.percent ?? null,
    base: row.base ?? null,
    budgetGroupId: row.budget_group_id ?? null,
    debtId: row.debt_id ?? null,
  }
}

function toRecurringAmount(row: RecurringAmountRow): RecurringAmount {
  return {
    id: row.id,
    recurringItemId: row.recurring_item_id,
    fromMonth: row.from_month,
    amountCents: row.amount_cents == null ? null : Number(row.amount_cents),
    percent: row.percent ?? null,
  }
}

export function assertPercent(value: number): void {
  if (!isValidPercent(value)) {
    throw new Error(`Invalid percent: ${value} (expected basis points between 1 and 10000)`)
  }
}

/** Throws unless the kind may use the base (business costs: gross revenue; outflows: net profit or personal income). */
export function assertBase(kind: ItemKind, base: PercentBase | null | undefined): asserts base is PercentBase {
  if (!base || !allowedBases(kind).includes(base)) {
    throw new Error(`A ${kind} item cannot be a percent of ${base ?? 'nothing'}`)
  }
}

export function assertBudgetGroup(kind: ItemKind, group: string | null | undefined): void {
  if (group != null && kind !== 'fixed' && kind !== 'other_outflow') {
    throw new Error('Only outflows have a budget group')
  }
}

export function assertDebt(kind: ItemKind, debt: string | null | undefined): void {
  if (debt != null && kind !== 'fixed' && kind !== 'other_outflow') {
    throw new Error('Only outflows can be linked to a debt')
  }
}

export function assertDueDay(kind: ItemKind, day: number | null | undefined): void {
  if (day == null) return
  if (kind !== 'fixed' && kind !== 'other_outflow') throw new Error('Only outflows have a due day')
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error(`Invalid due day: ${day}`)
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
  const isOwnerSalary = input.isOwnerSalary ?? false
  if (isOwnerSalary && input.kind !== 'business_cost') {
    throw new Error("Only a business cost can be the owner's salary")
  }
  const isSalary = input.isSalary ?? false
  if (isSalary && input.kind !== 'personal_income') {
    throw new Error('Only a personal income item can be a salary')
  }
  const amountType = input.amountType ?? 'fixed'
  let percent: number | null = null
  let base: PercentBase | null = null
  if (amountType === 'percent') {
    percent = input.percent ?? NaN
    assertPercent(percent)
    assertBase(input.kind, input.base)
    base = input.base
  } else {
    assertCents(input.defaultAmountCents)
  }
  assertBudgetGroup(input.kind, input.budgetGroupId)
  assertDebt(input.kind, input.debtId)
  assertDueDay(input.kind, input.dueDay)
  const { data, error } = await getClient()
    .from('recurring_items')
    .insert({
      household_id: householdId,
      kind: input.kind,
      name: cleanName(input.name),
      default_amount_cents: amountType === 'percent' ? 0 : input.defaultAmountCents,
      start_month: input.startMonth,
      end_month: input.endMonth ?? null,
      is_owner_salary: isOwnerSalary,
      ...(isSalary && { is_salary: true }),
      category_id: input.categoryId ?? null,
      amount_type: amountType,
      percent,
      base,
      budget_group_id: input.budgetGroupId ?? null,
      debt_id: input.debtId ?? null,
      ...(input.dueDay != null && { due_day: input.dueDay }),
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
  if (item.amountType === 'percent') throw new Error(`"${item.name}" is a percent item; change its percent instead`)
  return upsertChange(item, fromMonth, { amount_cents: amountCents, percent: null }, 'amount')
}

/** Sets a percent item's percent from fromMonth on (ADR-026); earlier months keep theirs. */
export async function changePercentFrom(itemId: string, fromMonth: Month, percent: number): Promise<RecurringAmount> {
  assertMonth(fromMonth)
  assertPercent(percent)
  const item = await getRecurringItem(itemId)
  assertActive(item, fromMonth)
  if (item.amountType !== 'percent') throw new Error(`"${item.name}" is a fixed item; change its amount instead`)
  return upsertChange(item, fromMonth, { amount_cents: null, percent }, 'percent')
}

async function upsertChange(
  item: RecurringItem,
  fromMonth: Month,
  value: { amount_cents: number | null; percent: number | null },
  what: string,
): Promise<RecurringAmount> {
  const { data, error } = await getClient()
    .from('recurring_amounts')
    .upsert(
      { household_id: item.householdId, recurring_item_id: item.id, from_month: fromMonth, ...value },
      { onConflict: 'recurring_item_id,from_month' },
    )
    .select(AMOUNT_COLUMNS)
    .single<RecurringAmountRow>()
  if (error) throw new Error(`Failed to change ${what}: ${error.message}`)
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

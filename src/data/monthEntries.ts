// A month's plan and its per-month entries (ADR-006). A month_entries row for a recurring
// item is created only when that month is edited or settled; until then the month is built
// from the item and its amount changes alone.
//
// Marking an item received that enters the checking account (owner's salary, personal income;
// see checkingIncome in src/domain/balances.ts) also creates that income transaction and links
// it through transaction_id; undo deletes it (ADR-017). Outflows only change status until T10.

import { checkingIncome } from '../domain/balances.ts'
import { buildMonth, type MonthItem } from '../domain/recurrence.ts'
import type { Month } from '../domain/month.ts'
import { requireCheckingAccount } from './accounts.ts'
import { getClient } from './client.ts'
import { AMOUNT_COLUMNS, assertActive, assertCents, assertMonth, getRecurringItem, ITEM_COLUMNS } from './recurring.ts'
import { createPlanIncome, deleteTransaction } from './transactions.ts'
import type { EntryStatus, ItemKind, MonthEntryRow, RecurringAmountRow, RecurringItemRow } from './types.ts'

export type MonthEntry = {
  id: string
  householdId: string
  month: Month
  /** Null = one-off. */
  recurringItemId: string | null
  kind: ItemKind
  /** Null on a recurring item's entry = the item's name. */
  name: string | null
  /** Null on a recurring item's entry = the current amount. */
  amountCents: number | null
  status: EntryStatus
  transactionId: string | null
}

export type NewOneOff = {
  month: Month
  kind: ItemKind
  name: string
  amountCents: number
}

/** Identifies an item of a month, as getMonth returns it. */
export type MonthItemRef = Pick<MonthItem, 'month' | 'recurringItemId' | 'entryId'>

const ENTRY_COLUMNS =
  'id, household_id, month, recurring_item_id, kind, name, amount_cents, status, transaction_id, created_at'

function toMonthEntry(row: MonthEntryRow): MonthEntry {
  return {
    id: row.id,
    householdId: row.household_id,
    month: row.month,
    recurringItemId: row.recurring_item_id,
    kind: row.kind,
    name: row.name,
    amountCents: row.amount_cents === null ? null : Number(row.amount_cents),
    status: row.status,
    transactionId: row.transaction_id,
  }
}

/** The month's items (recurring + one-offs) for the signed-in user's household (RLS). */
export async function getMonth(month: Month): Promise<MonthItem[]> {
  assertMonth(month)
  const client = getClient()
  const [items, amounts, entries] = await Promise.all([
    client
      .from('recurring_items')
      .select(ITEM_COLUMNS)
      .lte('start_month', month)
      .or(`end_month.is.null,end_month.gte.${month}`)
      .order('created_at'),
    client.from('recurring_amounts').select(AMOUNT_COLUMNS).lte('from_month', month),
    client.from('month_entries').select(ENTRY_COLUMNS).eq('month', month).order('created_at'),
  ])
  const error = items.error ?? amounts.error ?? entries.error
  if (error) throw new Error(`Failed to load month: ${error.message}`)
  const amountRows = (amounts.data ?? []) as RecurringAmountRow[]
  const entryRows = (entries.data ?? []) as MonthEntryRow[]
  return buildMonth(
    month,
    ((items.data ?? []) as RecurringItemRow[]).map((row) => ({
      ...row,
      default_amount_cents: Number(row.default_amount_cents),
    })),
    amountRows.map((row) => ({ ...row, amount_cents: Number(row.amount_cents) })),
    entryRows.map((row) => ({ ...row, amount_cents: row.amount_cents === null ? null : Number(row.amount_cents) })),
  )
}

/** Upserts the (item, month) entry, changing only the given columns. */
async function upsertItemEntry(
  itemId: string,
  month: Month,
  values: { amount_cents?: number; status?: EntryStatus; transaction_id?: string | null },
): Promise<MonthEntry> {
  const item = await getRecurringItem(itemId)
  assertActive(item, month)
  const { data, error } = await getClient()
    .from('month_entries')
    .upsert(
      { household_id: item.householdId, recurring_item_id: item.id, month, kind: item.kind, ...values },
      { onConflict: 'recurring_item_id,month' },
    )
    .select(ENTRY_COLUMNS)
    .single<MonthEntryRow>()
  if (error) throw new Error(`Failed to save month entry: ${error.message}`)
  return toMonthEntry(data)
}

/** Sets a recurring item's amount for this month only. Other months are unaffected. */
export async function overrideAmount(itemId: string, month: Month, amountCents: number): Promise<MonthEntry> {
  assertMonth(month)
  assertCents(amountCents)
  return upsertItemEntry(itemId, month, { amount_cents: amountCents })
}

export async function createOneOff(householdId: string, input: NewOneOff): Promise<MonthEntry> {
  assertMonth(input.month)
  assertCents(input.amountCents)
  const name = input.name.trim()
  if (!name) throw new Error('Name is required')
  const { data, error } = await getClient()
    .from('month_entries')
    .insert({
      household_id: householdId,
      month: input.month,
      recurring_item_id: null,
      kind: input.kind,
      name,
      amount_cents: input.amountCents,
      status: 'pending',
    })
    .select(ENTRY_COLUMNS)
    .single<MonthEntryRow>()
  if (error) throw new Error(`Failed to create one-off: ${error.message}`)
  return toMonthEntry(data)
}

type StatusValues = { status: EntryStatus; transaction_id?: string | null }

async function setStatus(ref: MonthItemRef, values: StatusValues): Promise<MonthEntry> {
  if (ref.entryId !== null) {
    const { data, error } = await getClient()
      .from('month_entries')
      .update(values)
      .eq('id', ref.entryId)
      .select(ENTRY_COLUMNS)
      .single<MonthEntryRow>()
    if (error) throw new Error(`Failed to update status: ${error.message}`)
    return toMonthEntry(data)
  }
  if (ref.recurringItemId === null) throw new Error('A month item needs an entry or a recurring item')
  assertMonth(ref.month)
  return upsertItemEntry(ref.recurringItemId, ref.month, values)
}

/** The item as the month shows it now (fresh amount and kind), or undefined if it is not in the month. */
async function findItem(ref: MonthItemRef): Promise<MonthItem | undefined> {
  if (ref.entryId === null && ref.recurringItemId === null) return undefined
  assertMonth(ref.month)
  const items = await getMonth(ref.month)
  return items.find((item) =>
    ref.entryId !== null ? item.entryId === ref.entryId : item.recurringItemId === ref.recurringItemId,
  )
}

/** The month's entry for the item, if one exists. */
async function findEntry(ref: MonthItemRef): Promise<MonthEntry | null> {
  let query = getClient().from('month_entries').select(ENTRY_COLUMNS)
  if (ref.entryId !== null) query = query.eq('id', ref.entryId)
  else if (ref.recurringItemId !== null) query = query.eq('recurring_item_id', ref.recurringItemId).eq('month', ref.month)
  else return null
  const { data, error } = await query.maybeSingle<MonthEntryRow>()
  if (error) throw new Error(`Failed to load month entry: ${error.message}`)
  return data ? toMonthEntry(data) : null
}

/**
 * Marks the item paid (outflows) or received (income) in its month. When the item enters the
 * checking account, the income transaction is created first and the entry is marked done with
 * it, so a failure never leaves a received item without its money (or the money twice).
 */
export async function markDone(ref: MonthItemRef): Promise<MonthEntry> {
  const item = await findItem(ref)
  const income = item ? checkingIncome(item) : 0
  if (!item || income === 0) return setStatus(ref, { status: 'done' })

  const existing = await findEntry(ref)
  if (existing?.transactionId) return setStatus(ref, { status: 'done' })

  const account = await requireCheckingAccount()
  // The transaction links to the entry, so a recurring item's entry must exist first.
  const entry = existing ?? (await setStatus(ref, { status: 'pending' }))
  const transaction = await createPlanIncome({
    account,
    amountCents: income,
    month: item.month,
    description: item.name,
    monthEntryId: entry.id,
  })
  try {
    return await setStatus({ ...ref, entryId: entry.id }, { status: 'done', transaction_id: transaction.id })
  } catch (error) {
    await deleteTransaction(transaction.id).catch(() => undefined)
    throw error
  }
}

/** Undoes markDone, deleting the income transaction it created, if any. */
export async function markPending(ref: MonthItemRef): Promise<MonthEntry> {
  const entry = await findEntry(ref)
  if (entry?.transactionId) {
    await deleteTransaction(entry.transactionId)
    return setStatus({ ...ref, entryId: entry.id }, { status: 'pending', transaction_id: null })
  }
  return setStatus(ref, { status: 'pending' })
}

/** Changes a one-off's amount (one-offs exist in a single month, so no other month changes). */
export async function updateOneOffAmount(entryId: string, amountCents: number): Promise<MonthEntry> {
  assertCents(amountCents)
  const { data, error } = await getClient()
    .from('month_entries')
    .update({ amount_cents: amountCents })
    .eq('id', entryId)
    .is('recurring_item_id', null)
    .select(ENTRY_COLUMNS)
    .single<MonthEntryRow>()
  if (error) throw new Error(`Failed to update one-off: ${error.message}`)
  return toMonthEntry(data)
}

/**
 * Drops a recurring item's single-month override in that month, so the month follows the
 * item's amount changes again. Status is kept. Does nothing when the month has no entry.
 */
export async function clearOverride(itemId: string, month: Month): Promise<void> {
  assertMonth(month)
  const { error } = await getClient()
    .from('month_entries')
    .update({ amount_cents: null })
    .eq('recurring_item_id', itemId)
    .eq('month', month)
  if (error) throw new Error(`Failed to clear override: ${error.message}`)
}

// A month's plan and its per-month entries (ADR-006). A month_entries row for a recurring
// item is created only when that month is edited or settled; until then the month is built
// from the item and its amount changes alone.
//
// Marking an item done that moves money also creates that transaction and links it through
// transaction_id; undo deletes it (both legs of a transfer). Business revenue enters the business
// account and business costs leave it; the owner's salary is a transfer business → checking
// (ADR-031); personal income enters checking (ADR-017); fixed expenses and other outflows leave
// it (ADR-018). See planMovement in src/domain/balances.ts.

import { planMovement, type PlanMovement } from '../domain/balances.ts'
import { buildMonth, type MonthItem } from '../domain/recurrence.ts'
import type { Month } from '../domain/month.ts'
import { isBusinessKind } from '../domain/profile.ts'
import { requireBusinessAccount, requireCheckingAccount, type Account } from './accounts.ts'
import { getClient } from './client.ts'
import { isBusinessHidden } from './profile.ts'
import {
  AMOUNT_COLUMNS,
  amountInput,
  assertActive,
  assertBudgetGroup,
  assertCents,
  assertDebt,
  assertDueDay,
  assertMonth,
  getRecurringItem,
  ITEM_COLUMNS,
  itemInput,
  updateRecurringItem,
  type RecurringItem,
} from './recurring.ts'
import {
  createBusinessTransfer,
  createPlanExpense,
  createPlanIncome,
  deletePlanTransaction,
  type Transaction,
} from './transactions.ts'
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
  /** One-off outflows only; null = the kind's default group (ADR-030). */
  budgetGroupId: string | null
  /** One-off outflows only: paying it records a payment on this debt (T16). */
  debtId: string | null
}

export type NewOneOff = {
  month: Month
  kind: ItemKind
  name: string
  amountCents: number
  /** Outflows only; omitted = the kind's default group (ADR-030). */
  budgetGroupId?: string | null
  /** Outflows only; omitted = not a debt payment (T16). */
  debtId?: string | null
  /** Outflows only; day of the month it is due (1–31). */
  dueDay?: number | null
}

/** Identifies an item of a month, as getMonth returns it. */
export type MonthItemRef = Pick<MonthItem, 'month' | 'recurringItemId' | 'entryId'>

const ENTRY_COLUMNS =
  'id, household_id, month, recurring_item_id, kind, name, amount_cents, status, transaction_id, budget_group_id, debt_id, due_day, created_by, created_at'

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
    budgetGroupId: row.budget_group_id ?? null,
    debtId: row.debt_id ?? null,
  }
}

/**
 * The month's items (recurring + one-offs) for the signed-in user's household (RLS). With a
 * salary-only profile the CNPJ items are left out, of the list and of every base (ADR-051).
 */
export async function getMonth(month: Month): Promise<MonthItem[]> {
  assertMonth(month)
  const client = getClient()
  const [businessHidden, items, amounts, entries] = await Promise.all([
    isBusinessHidden(month),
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
  const shown = <Row extends { kind: ItemKind }>(rows: Row[]) =>
    businessHidden ? rows.filter((row) => !isBusinessKind(row.kind)) : rows
  const entryRows = shown((entries.data ?? []) as MonthEntryRow[])
  const paidAmounts = await getPaidAmounts(entryRows)
  return buildMonth(
    month,
    shown((items.data ?? []) as RecurringItemRow[]).map(itemInput),
    amountRows.map(amountInput),
    entryRows.map((row) => ({
      ...row,
      amount_cents: row.amount_cents === null ? null : Number(row.amount_cents),
      budget_group_id: row.budget_group_id ?? null,
      debt_id: row.debt_id ?? null,
    })),
    paidAmounts,
  )
}

/** Amount each done entry's transaction moved, so a paid line keeps it (ADR-026, amended). */
async function getPaidAmounts(entries: readonly MonthEntryRow[]): Promise<Map<string, number>> {
  const ids = entries.flatMap((row) => (row.status === 'done' && row.transaction_id ? [row.transaction_id] : []))
  if (ids.length === 0) return new Map()
  const { data, error } = await getClient().from('transactions').select('id, amount_cents').in('id', ids)
  if (error) throw new Error(`Failed to load paid amounts: ${error.message}`)
  return new Map(((data ?? []) as { id: string; amount_cents: number | string }[]).map((row) => [row.id, Number(row.amount_cents)]))
}

/** Upserts the (item, month) entry, changing only the given columns. */
async function upsertItemEntry(
  itemId: string,
  month: Month,
  values: { amount_cents?: number; status?: EntryStatus; transaction_id?: string | null },
  check?: (item: RecurringItem) => void,
): Promise<MonthEntry> {
  const item = await getRecurringItem(itemId)
  assertActive(item, month)
  check?.(item)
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

/**
 * Sets a recurring item's amount for this month only. Other months are unaffected. A percent
 * item's amount follows its base, so it is never overridden: skip the month instead.
 */
export async function overrideAmount(itemId: string, month: Month, amountCents: number): Promise<MonthEntry> {
  assertMonth(month)
  assertCents(amountCents)
  return upsertItemEntry(itemId, month, { amount_cents: amountCents }, (item) => {
    if (item.amountType === 'percent') throw new Error(`"${item.name}" is a percent item; skip the month instead`)
  })
}

/**
 * "Pular este mês" for a percent item (ADR-026): its amount is 0 in this month only. Undo with
 * clearOverride, which makes the month follow its base again.
 */
export async function skipMonth(itemId: string, month: Month): Promise<MonthEntry> {
  assertMonth(month)
  return upsertItemEntry(itemId, month, { amount_cents: 0 }, (item) => {
    if (item.amountType !== 'percent') throw new Error(`"${item.name}" is a fixed item; override its amount instead`)
  })
}

export async function createOneOff(householdId: string, input: NewOneOff): Promise<MonthEntry> {
  assertMonth(input.month)
  assertCents(input.amountCents)
  const name = input.name.trim()
  if (!name) throw new Error('Name is required')
  assertBudgetGroup(input.kind, input.budgetGroupId)
  assertDebt(input.kind, input.debtId)
  assertDueDay(input.kind, input.dueDay)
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
      budget_group_id: input.budgetGroupId ?? null,
      debt_id: input.debtId ?? null,
      ...(input.dueDay != null && { due_day: input.dueDay }),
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

type Settlement = { item: MonthItem; movement: PlanMovement; entryId: string }

/**
 * Creates what settling the item moves and returns the transaction the entry links to: the
 * income or expense, or, for the owner's salary, the checking leg of the transfer.
 */
async function createSettlement(
  { item, movement, entryId }: Settlement,
  accounts: { business: Account | null; checking: Account | null },
): Promise<Transaction> {
  const common = { month: item.month, description: item.name, monthEntryId: entryId }
  const debtId = item.debtId
  if (accounts.business && accounts.checking && movement.business !== 0 && movement.checking !== 0) {
    const [, into] = await createBusinessTransfer({
      ...common,
      business: accounts.business,
      checking: accounts.checking,
      amountCents: movement.checking,
    })
    return into
  }
  const signed = movement.business !== 0 ? movement.business : movement.checking
  const account = movement.business !== 0 ? accounts.business : accounts.checking
  if (!account) throw new Error('No account to settle the item')
  // Only an expense out of checking pays a debt; the plan items that move the business never carry one.
  return signed > 0 ? createPlanIncome({ ...common, account, amountCents: signed }) : createPlanExpense({ ...common, account, amountCents: -signed, debtId })
}

/**
 * Marks the item paid (outflows) or received (income) in its month. When the item moves money,
 * its transaction is created first and the entry is marked done with it, so a failure never
 * leaves a done item without its money (or twice). A business item needs the business account
 * (NoBusinessAccountError), a personal one the checking account (NoCheckingAccountError).
 */
export async function markDone(ref: MonthItemRef): Promise<MonthEntry> {
  const item = await findItem(ref)
  const movement = item ? planMovement(item) : { checking: 0, business: 0 }
  if (!item || (movement.checking === 0 && movement.business === 0)) return setStatus(ref, { status: 'done' })

  const existing = await findEntry(ref)
  if (existing?.transactionId) return setStatus(ref, { status: 'done' })

  const business = movement.business !== 0 ? await requireBusinessAccount() : null
  const checking = movement.checking !== 0 ? await requireCheckingAccount() : null
  // The transaction links to the entry, so a recurring item's entry must exist first.
  const entry = existing ?? (await setStatus(ref, { status: 'pending' }))
  const transaction = await createSettlement({ item, movement, entryId: entry.id }, { business, checking })
  try {
    return await setStatus({ ...ref, entryId: entry.id }, { status: 'done', transaction_id: transaction.id })
  } catch (error) {
    await deletePlanTransaction(transaction.id).catch(() => undefined)
    throw error
  }
}

/** Undoes markDone, deleting the transaction it created (both legs of a transfer), if any. */
export async function markPending(ref: MonthItemRef): Promise<MonthEntry> {
  const entry = await findEntry(ref)
  if (entry?.transactionId) {
    await deletePlanTransaction(entry.transactionId)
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
 * Renames a month item (T11a). A recurring item is renamed itself, so every month shows the new
 * name (the name is not part of the "from month X on" history); a one-off only exists in its month.
 * Transactions already created keep the name they were paid with, like a renamed category (ADR-020).
 */
export async function renameItem(ref: Pick<MonthItemRef, 'recurringItemId' | 'entryId'>, name: string): Promise<void> {
  const clean = name.trim()
  if (!clean) throw new Error('Name is required')
  if (ref.recurringItemId !== null) {
    await updateRecurringItem(ref.recurringItemId, { name: clean })
    return
  }
  if (ref.entryId === null) throw new Error('A month item needs an entry or a recurring item')
  const { error } = await getClient()
    .from('month_entries')
    .update({ name: clean })
    .eq('id', ref.entryId)
    .is('recurring_item_id', null)
    .select(ENTRY_COLUMNS)
    .single<MonthEntryRow>()
  if (error) throw new Error(`Failed to rename one-off: ${error.message}`)
}

/**
 * Deletes a one-off (T11a). When it was paid or received, its transaction goes first, as in
 * markPending, so the checking balance never keeps money for an item that no longer exists.
 * Recurring items are never deleted: they end from a month on (endRecurringItem).
 */
export async function deleteOneOff(entryId: string): Promise<void> {
  const { data, error: loadError } = await getClient()
    .from('month_entries')
    .select(ENTRY_COLUMNS)
    .eq('id', entryId)
    .single<MonthEntryRow>()
  if (loadError) throw new Error(`Failed to load one-off: ${loadError.message}`)
  const entry = toMonthEntry(data)
  if (entry.recurringItemId !== null) throw new Error('A recurring item is ended from a month on, not deleted')
  if (entry.transactionId) await deletePlanTransaction(entry.transactionId)
  const { error } = await getClient().from('month_entries').delete().eq('id', entryId).is('recurring_item_id', null)
  if (error) throw new Error(`Failed to delete one-off: ${error.message}`)
}

/**
 * Drops a recurring item's single-month override in that month, so the month follows the
 * item's amount changes again (or, for a percent item, un-skips it). Status is kept. Does
 * nothing when the month has no entry.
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

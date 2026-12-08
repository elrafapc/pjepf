// Builds one month's plan from recurring templates, "from month X on" amount changes and
// per-month entries (ADR-006). Pure: everything comes from the arguments.
//
// Amount precedence for a recurring item in a month:
//   1. that month's entry, when it carries an amount (single-month override)
//   2. the latest amount change whose from_month is on or before the month
//   3. the item's default amount
// A recurring item outside [start_month, end_month] is hidden, even if an entry exists.
// A one-off entry (no recurring item) appears only in its own month.

import { compareMonths, isBetween, type Month } from './month.ts'

export type ItemKind = 'business_revenue' | 'business_cost' | 'personal_income' | 'fixed' | 'other_outflow'
export type EntryStatus = 'pending' | 'done'

// Input shapes use the database column names, so rows from src/data/types.ts fit as they are.
export type RecurringItemInput = {
  id: string
  kind: ItemKind
  name: string
  default_amount_cents: number
  start_month: Month
  end_month: Month | null
  is_owner_salary: boolean
  category_id: string | null
}

export type RecurringAmountInput = {
  recurring_item_id: string
  from_month: Month
  amount_cents: number
}

export type MonthEntryInput = {
  id: string
  month: Month
  recurring_item_id: string | null
  kind: ItemKind
  name: string | null
  amount_cents: number | null
  status: EntryStatus
  transaction_id: string | null
}

/** Where a month item's amount came from. */
export type AmountSource = 'entry' | 'amount_change' | 'default' | 'one_off'

export type MonthItem = {
  month: Month
  /** Null = one-off. */
  recurringItemId: string | null
  /** Null = no entry yet for this month (nothing edited or paid). */
  entryId: string | null
  kind: ItemKind
  name: string
  amountCents: number
  amountSource: AmountSource
  status: EntryStatus
  transactionId: string | null
  isOwnerSalary: boolean
  categoryId: string | null
}

/** Amount for a recurring item in a month, ignoring entries: latest change on or before it, else the default. */
export function currentAmount(
  month: Month,
  item: Pick<RecurringItemInput, 'id' | 'default_amount_cents'>,
  amounts: readonly RecurringAmountInput[],
): { amountCents: number; source: 'amount_change' | 'default' } {
  let latest: RecurringAmountInput | undefined
  for (const change of amounts) {
    if (change.recurring_item_id !== item.id) continue
    if (compareMonths(change.from_month, month) > 0) continue
    if (!latest || compareMonths(change.from_month, latest.from_month) > 0) latest = change
  }
  return latest
    ? { amountCents: latest.amount_cents, source: 'amount_change' }
    : { amountCents: item.default_amount_cents, source: 'default' }
}

/**
 * Items of a month: active recurring items (in the given order), then that month's one-offs
 * (in the given order). Entries and amount changes from other months are ignored.
 */
export function buildMonth(
  month: Month,
  items: readonly RecurringItemInput[],
  amounts: readonly RecurringAmountInput[],
  entries: readonly MonthEntryInput[],
): MonthItem[] {
  const monthEntries = entries.filter((entry) => compareMonths(entry.month, month) === 0)
  const entryByItem = new Map<string, MonthEntryInput>()
  for (const entry of monthEntries) {
    if (entry.recurring_item_id !== null) entryByItem.set(entry.recurring_item_id, entry)
  }

  const result: MonthItem[] = []

  for (const item of items) {
    if (!isBetween(month, item.start_month, item.end_month)) continue
    const entry = entryByItem.get(item.id)
    const fallback = currentAmount(month, item, amounts)
    const override = entry?.amount_cents ?? null
    result.push({
      month,
      recurringItemId: item.id,
      entryId: entry?.id ?? null,
      kind: item.kind,
      name: entry?.name ?? item.name,
      amountCents: override ?? fallback.amountCents,
      amountSource: override !== null ? 'entry' : fallback.source,
      status: entry?.status ?? 'pending',
      transactionId: entry?.transaction_id ?? null,
      isOwnerSalary: item.is_owner_salary,
      categoryId: item.category_id,
    })
  }

  for (const entry of monthEntries) {
    if (entry.recurring_item_id !== null) continue
    if (entry.name === null || entry.amount_cents === null) {
      throw new Error(`One-off entry ${entry.id} needs a name and an amount`)
    }
    result.push({
      month,
      recurringItemId: null,
      entryId: entry.id,
      kind: entry.kind,
      name: entry.name,
      amountCents: entry.amount_cents,
      amountSource: 'one_off',
      status: entry.status,
      transactionId: entry.transaction_id,
      isOwnerSalary: false,
      categoryId: null,
    })
  }

  return result
}

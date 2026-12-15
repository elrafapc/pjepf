// Builds one month's plan from recurring templates, "from month X on" amount changes and
// per-month entries (ADR-006). Pure: everything comes from the arguments.
//
// Amount precedence for a recurring item in a month:
//   1. that month's entry, when it carries an amount (single-month override)
//   2. the latest amount change whose from_month is on or before the month
//   3. the item's default amount
// A recurring item outside [start_month, end_month] is hidden, even if an entry exists.
// A one-off entry (no recurring item) appears only in its own month.
//
// Percent items (ADR-026): the same precedence picks the percent (latest change carrying a
// percent, else the item's percent); the amount is then computed from the month's base by
// resolvePercentAmounts (src/domain/percent.ts), unless the month entry sets an amount (0 = skipped).
//
// Paid lines (ADR-026, amended): an item marked done whose transaction is known shows the amount
// that transaction moved, whatever the precedence above says now. A later base change or a
// "from month X on" edit only reaches lines that are not paid.

import { compareMonths, isBetween, type Month } from './month.ts'
import { resolvePercentAmounts, type AmountType, type PercentBase } from './percent.ts'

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
  /** Personal income only: a salary counts in renda pessoal (ADR-050). Omitted = false. */
  is_salary?: boolean
  category_id: string | null
  /** Omitted = fixed. */
  amount_type?: AmountType
  /** Basis points; percent items only. */
  percent?: number | null
  base?: PercentBase | null
  /** Outflows only; null = the kind's default group (ADR-030). */
  budget_group_id?: string | null
  /** Outflows only: paying the item is a payment on this debt (T16). */
  debt_id?: string | null
  /** Outflows only: day of the month it is due (1–31). */
  due_day?: number | null
  /** Who entered it (ADR-057). */
  created_by?: string | null
}

/** A change carries an amount (fixed items) or a percent (percent items). */
export type RecurringAmountInput = {
  recurring_item_id: string
  from_month: Month
  amount_cents: number | null
  percent?: number | null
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
  /** Outflows only; null = the kind's default group (ADR-030). */
  budget_group_id?: string | null
  /** One-off outflows only: paying it is a payment on this debt (T16). */
  debt_id?: string | null
  /** One-off outflows only: day of the month it is due (1–31). */
  due_day?: number | null
  /** Who entered it (ADR-057). */
  created_by?: string | null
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
  /** Personal income only: a salary, part of renda pessoal (ADR-050). Absent = false. */
  isSalary?: boolean
  categoryId: string | null
  amountType: AmountType
  /** Basis points in effect this month; null for fixed items. */
  percent: number | null
  base: PercentBase | null
  /** Budget group of an outflow (ADR-030); null = the kind's default group (itemGroupId in budget.ts). */
  budgetGroupId: string | null
  /** The debt a payment of this outflow reduces (T16); null = none. */
  debtId: string | null
  /** Day of the month the outflow is due (1–31); absent = no due day. */
  dueDay?: number
  /** Who created the item or the one-off (not who paid it); absent when unknown. */
  createdBy?: string
  /** True when amountCents is what the paid transaction moved, not the plan's amount. */
  amountFromPayment?: boolean
}

/** Amount each paid transaction moved, by transaction id (any sign; the line shows its size). */
export type PaidAmounts = ReadonlyMap<string, number>

/** A done line with a known transaction takes that transaction's amount. */
function withPaidAmount(item: MonthItem, paid: PaidAmounts): MonthItem {
  if (item.status !== 'done' || item.transactionId === null) return item
  const cents = paid.get(item.transactionId)
  return cents === undefined ? item : { ...item, amountCents: Math.abs(cents), amountFromPayment: true }
}

/** A percent item set to 0 for its month ("Pular este mês"). */
export function isSkipped(item: Pick<MonthItem, 'amountType' | 'amountSource' | 'amountCents'>): boolean {
  return item.amountType === 'percent' && item.amountSource === 'entry' && item.amountCents === 0
}

/** Amount for a recurring item in a month, ignoring entries: latest change on or before it, else the default. */
export function currentAmount(
  month: Month,
  item: Pick<RecurringItemInput, 'id' | 'default_amount_cents'>,
  amounts: readonly RecurringAmountInput[],
): { amountCents: number; source: 'amount_change' | 'default' } {
  let latest: RecurringAmountInput | undefined
  for (const change of amounts) {
    if (change.recurring_item_id !== item.id || change.amount_cents === null) continue
    if (compareMonths(change.from_month, month) > 0) continue
    if (!latest || compareMonths(change.from_month, latest.from_month) > 0) latest = change
  }
  return latest?.amount_cents != null
    ? { amountCents: latest.amount_cents, source: 'amount_change' }
    : { amountCents: item.default_amount_cents, source: 'default' }
}

/** Percent for a percent item in a month: latest change carrying a percent on or before it, else the item's. */
export function currentPercent(
  month: Month,
  item: Pick<RecurringItemInput, 'id' | 'percent'>,
  amounts: readonly RecurringAmountInput[],
): { percent: number | null; source: 'amount_change' | 'default' } {
  let latest: RecurringAmountInput | undefined
  for (const change of amounts) {
    if (change.recurring_item_id !== item.id || change.percent == null) continue
    if (compareMonths(change.from_month, month) > 0) continue
    if (!latest || compareMonths(change.from_month, latest.from_month) > 0) latest = change
  }
  return latest?.percent != null
    ? { percent: latest.percent, source: 'amount_change' }
    : { percent: item.percent ?? null, source: 'default' }
}

/**
 * Items of a month: active recurring items (in the given order), then that month's one-offs
 * (in the given order). Entries and amount changes from other months are ignored. Paid lines take
 * their transaction's amount (paidAmounts); the other percent items get theirs from the month's
 * base, which is computed from the lines as shown, paid ones included.
 */
export function buildMonth(
  month: Month,
  items: readonly RecurringItemInput[],
  amounts: readonly RecurringAmountInput[],
  entries: readonly MonthEntryInput[],
  paidAmounts: PaidAmounts = new Map(),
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
    const amountType = item.amount_type ?? 'fixed'
    const percent = amountType === 'percent' ? currentPercent(month, item, amounts) : null
    const fallback = percent
      ? { amountCents: 0, source: percent.source }
      : currentAmount(month, item, amounts)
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
      ...(item.is_salary && { isSalary: true }),
      categoryId: item.category_id,
      amountType,
      percent: percent?.percent ?? null,
      base: amountType === 'percent' ? (item.base ?? null) : null,
      budgetGroupId: item.budget_group_id ?? null,
      debtId: item.debt_id ?? null,
      ...(item.due_day != null && { dueDay: item.due_day }),
      ...(item.created_by && { createdBy: item.created_by }),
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
      amountType: 'fixed',
      percent: null,
      base: null,
      budgetGroupId: entry.budget_group_id ?? null,
      debtId: entry.debt_id ?? null,
      ...(entry.due_day != null && { dueDay: entry.due_day }),
      ...(entry.created_by && { createdBy: entry.created_by }),
    })
  }

  return resolvePercentAmounts(result.map((item) => withPaidAmount(item, paidAmounts)))
}

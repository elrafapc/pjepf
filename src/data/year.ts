// Everything Relatórios → Ano reads (T18, ADR-058): the whole year in a handful of range queries, one
// per table, never one load per month. The report itself is built in memory by src/domain/year.ts.
//
// PostgREST returns at most 1000 rows per request, so the two big reads (plan rows and transactions)
// are read page by page; a busy year would otherwise be cut short without any error.

import { buildYear, monthsOfYear, type YearReport } from '../domain/year.ts'
import type { Month } from '../domain/month.ts'
import type { MonthEntryInput } from '../domain/recurrence.ts'
import { ACCOUNT_COLUMNS, toAccount } from './accounts.ts'
import { listMonthValuesBetween, listBudgetGroups } from './budget.ts'
import { listCategories } from './categories.ts'
import { getClient } from './client.ts'
import { getHouseholdStartMonth } from './dashboard.ts'
import { getIncomeProfile } from './profile.ts'
import { AMOUNT_COLUMNS, amountInput, ITEM_COLUMNS, itemInput } from './recurring.ts'
import { localDate, toTransaction, TRANSACTION_COLUMNS } from './transactions.ts'
import { neverGroupedIds } from '../domain/reports.ts'
import type { AccountRow, MonthEntryRow, RecurringAmountRow, RecurringItemRow, TransactionRow } from './types.ts'

const PAGE = 1000

const ENTRY_COLUMNS =
  'id, household_id, month, recurring_item_id, kind, name, amount_cents, status, transaction_id, budget_group_id, debt_id, due_day, created_by, created_at'

type Page = PromiseLike<{ data: unknown; error: { message: string } | null }>

/** Reads every row of a query, a page at a time (rows ordered by id so pages never overlap). */
export async function readAll<Row>(what: string, page: (from: number, to: number) => Page): Promise<Row[]> {
  const rows: Row[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    if (error) throw new Error(`Failed to load ${what}: ${error.message}`)
    const got = (data ?? []) as Row[]
    rows.push(...got)
    if (got.length < PAGE) return rows
  }
}

/** Relatórios → Ano for the household of the signed-in user (RLS). */
export async function getYear(year: number): Promise<YearReport> {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) throw new Error(`Invalid year: ${year}`)
  const client = getClient()
  const [first, ...rest] = monthsOfYear(year)
  const last = rest[rest.length - 1] as Month
  const firstMonth = first as Month

  const [startMonth, profile, groups, monthValues, categories, accounts, items, amounts, entries, byCompetence, byStatement] =
    await Promise.all([
      getHouseholdStartMonth(),
      getIncomeProfile(),
      listBudgetGroups(),
      listMonthValuesBetween(firstMonth, last),
      listCategories({ includeArchived: true }),
      // Archived accounts too: a closed card keeps its statements.
      client
        .from('accounts')
        .select(ACCOUNT_COLUMNS)
        .order('created_at')
        .then(({ data, error }) => {
          if (error) throw new Error(`Failed to load accounts: ${error.message}`)
          return ((data ?? []) as AccountRow[]).map(toAccount)
        }),
      readAll<RecurringItemRow>('plan items', (from, to) =>
        client
          .from('recurring_items')
          .select(ITEM_COLUMNS)
          .lte('start_month', last)
          .or(`end_month.is.null,end_month.gte.${firstMonth}`)
          .order('created_at')
          .order('id')
          .range(from, to),
      ),
      readAll<RecurringAmountRow>('plan amounts', (from, to) =>
        client.from('recurring_amounts').select(AMOUNT_COLUMNS).lte('from_month', last).order('id').range(from, to),
      ),
      readAll<MonthEntryRow>('month entries', (from, to) =>
        client
          .from('month_entries')
          .select(ENTRY_COLUMNS)
          .gte('month', firstMonth)
          .lte('month', last)
          .order('created_at')
          .order('id')
          .range(from, to),
      ),
      // Dated in the year (checking, boxes, Conta PJ and the date of every purchase)…
      readAll<TransactionRow>('transactions', (from, to) =>
        client
          .from('transactions')
          .select(TRANSACTION_COLUMNS)
          .gte('competence_month', firstMonth)
          .lte('competence_month', last)
          .order('id')
          .range(from, to),
      ),
      // …and on a statement due in it (a December purchase can fall on a January statement).
      readAll<TransactionRow>('statements', (from, to) =>
        client
          .from('transactions')
          .select(TRANSACTION_COLUMNS)
          .gte('invoice_month', firstMonth)
          .lte('invoice_month', last)
          .order('id')
          .range(from, to),
      ),
    ])

  const seen = new Set<string>()
  const transactions = [...byCompetence, ...byStatement]
    .filter((row) => !seen.has(row.id) && seen.add(row.id))
    .map(toTransaction)

  return buildYear({
    year,
    today: localDate(),
    startMonth,
    profile,
    groups,
    monthValues,
    items: items.map(itemInput),
    amounts: amounts.map(amountInput),
    entries: entries.map(
      (row): MonthEntryInput => ({
        ...row,
        amount_cents: row.amount_cents === null ? null : Number(row.amount_cents),
        budget_group_id: row.budget_group_id ?? null,
        debt_id: row.debt_id ?? null,
      }),
    ),
    transactions: transactions.map((t) => ({
      id: t.id,
      accountId: t.accountId,
      type: t.type,
      categoryId: t.categoryId,
      monthEntryId: t.monthEntryId,
      competenceMonth: t.competenceMonth,
      invoiceMonth: t.invoiceMonth,
      amountCents: t.amountCents,
    })),
    accounts: accounts.map((account) => ({
      id: account.id,
      type: account.type,
      name: account.name,
      color: account.color ?? null,
    })),
    categories,
    neverGrouped: neverGroupedIds(categories),
  })
}

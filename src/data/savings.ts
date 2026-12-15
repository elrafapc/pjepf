// Everything Relatórios → Onde economizar reads (T19, ADR-059): the month's spending and, for the
// averages, the latest closed months before it. Only expenses are read (nothing else is spending),
// by competence month and by statement month, a page at a time like the year report.

import { averageMonths, buildSavingsReport, type NecessityTransaction, type SavingsReport } from '../domain/necessity.ts'
import type { Month } from '../domain/month.ts'
import { ACCOUNT_COLUMNS, toAccount } from './accounts.ts'
import { listCategories, type Category } from './categories.ts'
import { getClient } from './client.ts'
import { listClosedMonths } from './emergencyFund.ts'
import { toTransaction, TRANSACTION_COLUMNS } from './transactions.ts'
import type { AccountRow, TransactionRow } from './types.ts'
import { readAll } from './year.ts'

/** A month's spending line, with what the drill-down shows. */
export type SpendingLine = NecessityTransaction & {
  id: string
  date: string
  description: string | null
  installmentNumber: number | null
  installmentCount: number | null
}

export type SavingsData = {
  report: SavingsReport
  categories: Category[]
  checkingId: string | null
  cardIds: string[]
  /** The selected month's and the averaged months' spending. */
  lines: SpendingLine[]
}

export async function getSavingsData(month: Month): Promise<SavingsData> {
  const client = getClient()
  const [categories, closed, accountRows] = await Promise.all([
    listCategories({ includeArchived: true }),
    listClosedMonths(),
    // Archived cards too: their statements still count (as in the year).
    client
      .from('accounts')
      .select(ACCOUNT_COLUMNS)
      .then(({ data, error }) => {
        if (error) throw new Error(`Failed to load accounts: ${error.message}`)
        return (data ?? []) as AccountRow[]
      }),
  ])
  const accounts = accountRows.map(toAccount)
  const checkingId = accounts.find((account) => account.type === 'checking')?.id ?? null
  const cardIds = accounts.filter((account) => account.type === 'card').map((account) => account.id)
  const months = [month, ...averageMonths(closed, month)]

  const [byCompetence, byStatement] = await Promise.all([
    readAll<TransactionRow>('transactions', (from, to) =>
      client
        .from('transactions')
        .select(TRANSACTION_COLUMNS)
        .eq('type', 'expense')
        .in('competence_month', months)
        .order('id')
        .range(from, to),
    ),
    readAll<TransactionRow>('statements', (from, to) =>
      client
        .from('transactions')
        .select(TRANSACTION_COLUMNS)
        .eq('type', 'expense')
        .in('invoice_month', months)
        .order('id')
        .range(from, to),
    ),
  ])
  const seen = new Set<string>()
  const lines = [...byCompetence, ...byStatement]
    .filter((row) => !seen.has(row.id) && seen.add(row.id))
    .map(toTransaction)
    .map(
      (t): SpendingLine => ({
        id: t.id,
        accountId: t.accountId,
        type: t.type,
        categoryId: t.categoryId,
        monthEntryId: t.monthEntryId,
        competenceMonth: t.competenceMonth,
        invoiceMonth: t.invoiceMonth,
        amountCents: t.amountCents,
        date: t.date,
        description: t.description,
        installmentNumber: t.installmentNumber,
        installmentCount: t.installmentCount,
      }),
    )

  const report = buildSavingsReport({
    month,
    checkingId,
    cardIds,
    categories: categories.map((c) => ({ id: c.id, name: c.name, necessity: c.necessity })),
    closedMonths: closed,
    transactions: lines,
  })
  return { report, categories, checkingId, cardIds, lines }
}

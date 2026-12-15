// What the app already holds, for one household: read from a backup file made by `npm run backup`
// (ADR-034) in a dry run, so it never connects to the database, or live with the secret key
// (scripts/import/db.ts) before a write. Both give the same AppState.
import { compareMonths, isMonth, type Month } from '../../src/domain/month.ts'
import type { Row } from '../../src/domain/backup.ts'
import { normalize } from './layout.ts'
import type { ImportRecord } from './mapping.ts'

export type AppAccount = {
  id: string
  name: string
  type: string
  archived: boolean
  isEmergencyFund: boolean
  openingBalanceCents: number
  closingDay: number | null
  dueDay: number | null
}

/** One transaction, as much of it as the balances and statement checks need. */
export type AppMovement = { accountId: string; amountCents: number; type: string; invoiceMonth: Month | null }

export type AppState = {
  /** The household's first month with data (getHouseholdStartMonth's rule), null when empty. */
  startMonth: Month | null
  accounts: AppAccount[]
  movements: AppMovement[]
  /** Rows already tagged by an earlier history import (any table), plus earlier batches. */
  importedRows: number
}

/** Same rule as getHouseholdStartMonth (src/data/dashboard.ts): the earliest of these three columns. */
export const START_SOURCES: [table: string, column: string][] = [
  ['recurring_items', 'start_month'],
  ['month_entries', 'month'],
  ['transactions', 'competence_month'],
]

/** Tables whose rows carry `import_batch`. */
export const BATCH_TABLES = ['transactions', 'month_entries', 'recurring_items', 'accounts', 'account_balance_history']

export function isHistoryBatch(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith('history-')
}

export function accountFromRow(row: Row): AppAccount {
  const day = (value: unknown) => (value === null || value === undefined ? null : Number(value))
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    type: String(row.type ?? ''),
    archived: row.archived === true,
    isEmergencyFund: row.is_emergency_fund === true,
    openingBalanceCents: Number(row.opening_balance_cents ?? 0),
    closingDay: day(row.closing_day),
    dueDay: day(row.due_day),
  }
}

export function movementFromRow(row: Row): AppMovement {
  return {
    accountId: String(row.account_id),
    amountCents: Number(row.amount_cents),
    type: String(row.type ?? ''),
    invoiceMonth: typeof row.invoice_month === 'string' ? (row.invoice_month as Month) : null,
  }
}

/** The households a backup file holds (a backup made with the secret key holds all of them). */
export function backupHouseholds(file: { tables?: Record<string, Row[]> }): string[] {
  return (file.tables?.households ?? []).map((row) => String(row.id))
}

/** The app's state from a backup file, for one household when given (rows of the others left out). */
export function appStateFromBackup(file: { tables?: Record<string, Row[]> }, householdId?: string): AppState {
  const all = file.tables ?? {}
  const rows = (table: string) => (all[table] ?? []).filter((row) => householdId === undefined || row.household_id === householdId)
  let startMonth: Month | null = null
  for (const [table, column] of START_SOURCES) {
    for (const row of rows(table)) {
      const month = row[column]
      if (typeof month !== 'string' || !isMonth(month)) continue
      if (startMonth === null || compareMonths(month, startMonth) < 0) startMonth = month
    }
  }
  const importedRows =
    BATCH_TABLES.reduce((total, table) => total + rows(table).filter((row) => isHistoryBatch(row.import_batch)).length, 0) +
    rows('import_batches').length
  return {
    startMonth,
    accounts: rows('accounts').map(accountFromRow),
    movements: rows('transactions').map(movementFromRow),
    importedRows,
  }
}

/** Opening balance + every transaction, per account (the app's balance rule, ADR-007). */
export function balancesOf(state: Pick<AppState, 'accounts' | 'movements'>): Record<string, number> {
  const balances: Record<string, number> = Object.fromEntries(state.accounts.map((a) => [a.id, a.openingBalanceCents]))
  for (const m of state.movements) if (m.accountId in balances) balances[m.accountId]! += m.amountCents
  return balances
}

export type AccountNeeds = {
  /** Card names the records use that the household has no active card for. */
  missingCards: string[]
  missingChecking: boolean
  missingEmergencyFund: boolean
}

/** Accounts the write step needs: every card named in the map, the conta corrente (statement payments) and the emergency fund. */
export function accountNeeds(records: ImportRecord[], accounts: AppAccount[]): AccountNeeds {
  const cards = new Set(accounts.filter((a) => a.type === 'card' && !a.archived).map((a) => normalize(a.name)))
  const named = [...new Set(records.flatMap((r) => (r.type === 'card_statement' && r.card ? [r.card] : [])))]
  return {
    missingCards: named.filter((name) => !cards.has(normalize(name))).sort(),
    missingChecking: records.some((r) => r.type === 'card_statement') && !accounts.some((a) => a.type === 'checking' && !a.archived),
    missingEmergencyFund: records.some((r) => r.type === 'savings_balance') && !accounts.some((a) => a.isEmergencyFund),
  }
}

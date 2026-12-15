// What the app already holds, read from a backup file made by `npm run backup` (ADR-034), so the
// dry run never connects to the database. The write step (T21) reads the same facts live.
import { compareMonths, isMonth, type Month } from '../../src/domain/month.ts'
import type { Row } from '../../src/domain/backup.ts'
import { normalize } from './layout.ts'
import type { ImportRecord } from './mapping.ts'

export type AppAccount = { id: string; name: string; type: string; archived: boolean; isEmergencyFund: boolean }

export type AppState = {
  /** The household's first month with data (getHouseholdStartMonth's rule), null when empty. */
  startMonth: Month | null
  accounts: AppAccount[]
  /** Rows already tagged by an earlier history import (transactions.import_batch). */
  importedRows: number
}

/** Same rule as getHouseholdStartMonth (src/data/dashboard.ts): the earliest of these three columns. */
const START_SOURCES: [table: string, column: string][] = [
  ['recurring_items', 'start_month'],
  ['month_entries', 'month'],
  ['transactions', 'competence_month'],
]

export function appStateFromBackup(file: { tables?: Record<string, Row[]> }): AppState {
  const tables = file.tables ?? {}
  let startMonth: Month | null = null
  for (const [table, column] of START_SOURCES) {
    for (const row of tables[table] ?? []) {
      const month = row[column]
      if (typeof month !== 'string' || !isMonth(month)) continue
      if (startMonth === null || compareMonths(month, startMonth) < 0) startMonth = month
    }
  }
  const accounts = (tables.accounts ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name ?? ''),
    type: String(row.type ?? ''),
    archived: row.archived === true,
    isEmergencyFund: row.is_emergency_fund === true,
  }))
  const importedRows = (tables.transactions ?? []).filter((row) => typeof row.import_batch === 'string').length
  return { startMonth, accounts, importedRows }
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

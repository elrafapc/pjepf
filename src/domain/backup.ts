// Backup file shape and table list, shared by the browser export and the local scripts
// (scripts/backup/*). No Node or browser APIs here, so both can import it (ADR-034).

export type Row = Record<string, unknown>

export type TableSpec = {
  name: string
  /** Columns that give a stable order while paging (the table's primary key). */
  orderBy: string[]
}

/**
 * Every app table in foreign-key order: a table comes after the ones it references, so restoring
 * top to bottom works. The one cycle (transactions.month_entry_id <-> month_entries.transaction_id)
 * is handled by restore in a second pass. A test keeps this list equal to the migrations' tables.
 */
export const TABLES: TableSpec[] = [
  { name: 'households', orderBy: ['id'] },
  { name: 'household_members', orderBy: ['household_id', 'user_id'] },
  { name: 'accounts', orderBy: ['id'] },
  { name: 'categories', orderBy: ['id'] },
  { name: 'budget_groups', orderBy: ['id'] },
  { name: 'debts', orderBy: ['id'] },
  { name: 'recurring_items', orderBy: ['id'] },
  { name: 'recurring_amounts', orderBy: ['id'] },
  { name: 'debt_balances', orderBy: ['id'] },
  { name: 'budget_month_values', orderBy: ['id'] },
  { name: 'month_settings', orderBy: ['id'] },
  { name: 'transactions', orderBy: ['id'] },
  { name: 'month_entries', orderBy: ['id'] },
  { name: 'account_balance_history', orderBy: ['id'] },
  { name: 'import_batches', orderBy: ['household_id', 'id'] },
]

export const TABLE_NAMES = TABLES.map((t) => t.name)

/** Minimal link between a user id in the backup and the auth user to recreate (no passwords, no secrets). */
export type BackupUser = { id: string; email: string }

export type BackupFile = {
  exportedAt: string
  schemaVersion: string
  users: BackupUser[]
  tables: Record<string, Row[]>
  counts: Record<string, number>
}

/**
 * The migration the browser export was written for (the latest migration file name). The scripts
 * read the real latest file; a test fails when this falls behind, so a new migration forces a review.
 */
export const SCHEMA_VERSION = '0023_history_import.sql'

export function assembleBackup(tables: Record<string, Row[]>, users: BackupUser[], schemaVersion: string, now: Date): BackupFile {
  const counts = Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, rows.length]))
  return { exportedAt: now.toISOString(), schemaVersion, users, tables, counts }
}

/** backup-YYYY-MM-DD-HHmm.json in the local time of whoever runs it. */
export function backupFileName(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  return `backup-${date}-${pad(now.getHours())}${pad(now.getMinutes())}.json`
}

/** Problems that make a file unusable for restore; empty means valid. */
export function validateBackup(value: unknown, expectedSchemaVersion: string): string[] {
  const problems: string[] = []
  if (typeof value !== 'object' || value === null) return ['The file is not a backup object.']
  const file = value as Partial<BackupFile>
  if (typeof file.exportedAt !== 'string') problems.push('Missing exportedAt.')
  if (file.schemaVersion !== expectedSchemaVersion) {
    problems.push(
      `Schema version mismatch: the file is ${String(file.schemaVersion)}, this code expects ${expectedSchemaVersion}. ` +
        'Restore into a project migrated to the same version.',
    )
  }
  if (!Array.isArray(file.users)) problems.push('Missing users.')
  if (typeof file.tables !== 'object' || file.tables === null) {
    problems.push('Missing tables.')
    return problems
  }
  for (const name of TABLE_NAMES) {
    const rows = file.tables[name]
    if (!Array.isArray(rows)) {
      problems.push(`Missing table: ${name}.`)
    } else if (file.counts?.[name] !== rows.length) {
      problems.push(`Count mismatch for ${name}: counts says ${String(file.counts?.[name])}, the file has ${rows.length} rows.`)
    }
  }
  return problems
}

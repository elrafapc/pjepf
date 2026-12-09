// Shared by the local backup scripts (T24a, ADR-034). Local only: uses the secret key.
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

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

export function migrationsDir(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'supabase', 'migrations')
}

/** The latest migration file name (e.g. `0008_debts.sql`) = the schema this code expects. */
export function latestMigration(dir = migrationsDir()): string {
  const files = readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()
  const latest = files[files.length - 1]
  if (!latest) throw new Error(`No migrations found in ${dir}`)
  return latest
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

export function formatCounts(counts: Record<string, number>): string {
  const width = Math.max(...TABLE_NAMES.map((name) => name.length))
  return TABLE_NAMES.map((name) => `  ${name.padEnd(width)}  ${counts[name] ?? 0}`).join('\n')
}

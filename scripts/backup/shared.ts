// Shared by the local backup scripts (T24a, ADR-034). Local only: uses the secret key.
// The table list and file shape live in src/domain/backup.ts, shared with the in-app export.
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export {
  TABLES,
  TABLE_NAMES,
  backupFileName,
  validateBackup,
  type BackupFile,
  type BackupUser,
  type Row,
  type TableSpec,
} from '../../src/domain/backup.ts'
import { TABLE_NAMES } from '../../src/domain/backup.ts'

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

export function formatCounts(counts: Record<string, number>): string {
  const width = Math.max(...TABLE_NAMES.map((name) => name.length))
  return TABLE_NAMES.map((name) => `  ${name.padEnd(width)}  ${counts[name] ?? 0}`).join('\n')
}

// Local export of every app table to backups/backup-YYYY-MM-DD-HHmm.json (T24a, ADR-034).
// Run: npm run backup   (needs VITE_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local)
// The file holds the household's real data: it stays out of Git (backups/ is ignored).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { assembleBackup } from '../../src/domain/backup.ts'
import { readTables } from '../../src/data/backupExport.ts'
import { backupFileName, formatCounts, latestMigration, type BackupFile, type BackupUser, type Row } from './shared.ts'

export { backupFileName }

/** Auth users are not exported; only the id → email link of the members, so restore can remap them. */
async function memberUsers(client: SupabaseClient, members: Row[]): Promise<BackupUser[]> {
  const ids = [...new Set(members.map((row) => String(row.user_id)))]
  const users: BackupUser[] = []
  for (const id of ids) {
    const { data, error } = await client.auth.admin.getUserById(id)
    if (error || !data.user?.email) throw new Error(`Could not read the email of member ${id}: ${error?.message ?? 'no email'}`)
    users.push({ id, email: data.user.email })
  }
  return users
}

export async function buildBackup(client: SupabaseClient, schemaVersion: string, now = new Date()): Promise<BackupFile> {
  const tables = await readTables(client)
  const users = await memberUsers(client, tables.household_members ?? [])
  return assembleBackup(tables, users, schemaVersion, now)
}

export function writeBackup(backup: BackupFile, dir: string, now: Date): string {
  mkdirSync(dir, { recursive: true })
  const path = join(dir, backupFileName(now))
  writeFileSync(path, JSON.stringify(backup, null, 2), { mode: 0o600 })
  return path
}

async function main() {
  const url = process.env.VITE_SUPABASE_URL
  const secretKey = process.env.SUPABASE_SECRET_KEY
  if (!url || !secretKey) {
    console.error('Missing VITE_SUPABASE_URL or SUPABASE_SECRET_KEY in .env.local')
    process.exit(1)
  }
  const client = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const now = new Date()
  const backup = await buildBackup(client, latestMigration(), now)
  const path = writeBackup(backup, 'backups', now)
  console.log(`Backup written to ${path}\n${formatCounts(backup.counts)}`)
  console.log('Keep a copy outside this computer. The file has real data: never commit it.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}

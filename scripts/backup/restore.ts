// Restore a backup file into an EMPTY project (T24a, ADR-034).
// Accepts files from every source: `npm run backup`, Mais → Backup (download) and the Google Drive copy.
// Run: npm run restore -- backups/<file>.json [--dry-run]
// Needs VITE_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local. Recreate the auth users (same
// emails) in the Supabase dashboard first: their ids change, restore remaps them by email.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { TABLES, formatCounts, latestMigration, validateBackup, type BackupFile, type Row } from './shared.ts'

const CHUNK = 500

export class RestoreError extends Error {}

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK))
  return out
}

async function insertRows(client: SupabaseClient, table: string, rows: Row[]) {
  for (const part of chunks(rows)) {
    const { error } = await client.from(table).insert(part)
    if (error) throw new RestoreError(`Could not insert into ${table}: ${error.message}`)
  }
}

async function assertEmpty(client: SupabaseClient) {
  for (const { name } of TABLES) {
    const { data, error } = await client.from(name).select('*').limit(1)
    if (error) throw new RestoreError(`Could not read ${name}: ${error.message}`)
    if (data && data.length > 0) {
      throw new RestoreError(`Refusing to restore: ${name} already has rows. Restore only into an empty project.`)
    }
  }
}

/** old user id → id of the auth user with the same email in the target project. */
async function mapUsers(client: SupabaseClient, backup: BackupFile): Promise<Map<string, string>> {
  const byEmail = new Map<string, string>()
  for (let page = 1; ; page++) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw new RestoreError(`Could not list auth users: ${error.message}`)
    for (const user of data.users) if (user.email) byEmail.set(user.email.toLowerCase(), user.id)
    if (data.users.length < 1000) break
  }
  const map = new Map<string, string>()
  for (const { id, email } of backup.users) {
    const found = byEmail.get(email.toLowerCase())
    if (!found) throw new RestoreError(`Create the auth user ${email} in the Supabase dashboard before restoring.`)
    map.set(id, found)
  }
  return map
}

export async function restoreBackup(client: SupabaseClient, backup: BackupFile, log: (line: string) => void = console.log) {
  await assertEmpty(client)
  const users = await mapUsers(client, backup)
  const mapUser = (id: unknown) => (typeof id === 'string' ? (users.get(id) ?? null) : null)
  const tables = backup.tables

  // The cycle between transactions and month entries: transactions go in without the link, month
  // entries after them, then the link is set in a second pass.
  const linked: Row[] = []
  const prepared = (name: string): Row[] => {
    const rows = tables[name] ?? []
    if (name === 'household_members') return rows.map((row) => ({ ...row, user_id: users.get(String(row.user_id)) }))
    if (name === 'transactions') {
      return rows.map((row) => {
        const next = { ...row, created_by: mapUser(row.created_by) }
        if (row.month_entry_id) {
          linked.push(next)
          return { ...next, month_entry_id: null }
        }
        return next
      })
    }
    // Every other table that records its author (0020).
    return rows.map((row) => ('created_by' in row ? { ...row, created_by: mapUser(row.created_by) } : row))
  }

  for (const { name } of TABLES) {
    await insertRows(client, name, prepared(name))
    if (name === 'households') {
      // Inserting a household seeds default categories and budget groups (0004, 0006 triggers);
      // the backup has its own, so the seeded ones go.
      const ids = (tables.households ?? []).map((row) => row.id)
      for (const seeded of ['categories', 'budget_groups']) {
        const { error } = await client.from(seeded).delete().in('household_id', ids)
        if (error) throw new RestoreError(`Could not clear seeded ${seeded}: ${error.message}`)
      }
    }
    log(`  ${name}: ${(tables[name] ?? []).length} rows`)
  }

  for (const part of chunks(linked)) {
    const { error } = await client.from('transactions').upsert(part, { onConflict: 'id' })
    if (error) throw new RestoreError(`Could not link transactions to month entries: ${error.message}`)
  }
}

export type RunOptions = {
  file: string
  dryRun: boolean
  /** Only called for a real restore: a dry run never connects. */
  getClient: () => SupabaseClient
  log?: (line: string) => void
}

export async function runRestore({ file, dryRun, getClient, log = console.log }: RunOptions) {
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new RestoreError(`Could not read ${file}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const problems = validateBackup(parsed, latestMigration())
  if (problems.length > 0) throw new RestoreError(`Invalid backup:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
  const backup = parsed as BackupFile
  log(`Backup of ${backup.exportedAt}, schema ${backup.schemaVersion}\n${formatCounts(backup.counts)}`)
  if (dryRun) {
    log('Dry run: the file is valid and nothing was changed.')
    return
  }
  log('Restoring:')
  await restoreBackup(getClient(), backup, log)
  log('Restore finished.')
}

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const file = args.find((arg) => !arg.startsWith('--'))
  if (!file) {
    console.error('Usage: npm run restore -- <backup.json> [--dry-run]')
    process.exit(1)
  }
  await runRestore({
    file,
    dryRun,
    getClient: () => {
      const url = process.env.VITE_SUPABASE_URL
      const secretKey = process.env.SUPABASE_SECRET_KEY
      if (!url || !secretKey) throw new RestoreError('Missing VITE_SUPABASE_URL or SUPABASE_SECRET_KEY in .env.local')
      return createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    },
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}

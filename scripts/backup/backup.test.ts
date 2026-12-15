// T24a: export shape and counts, restore order, refusal on a non-empty project, dry run.
// A fake client stands in for Supabase; nothing here touches the network or real data.
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { backupFileName, buildBackup, writeBackup } from './export.ts'
import { RestoreError, restoreBackup, runRestore } from './restore.ts'
import { SCHEMA_VERSION } from '../../src/domain/backup.ts'
import { TABLE_NAMES, latestMigration, migrationsDir, validateBackup, type BackupFile, type Row } from './shared.ts'

type Call = { op: string; table: string; rows?: Row[] }

function fakeClient(data: Record<string, Row[]>, authUsers: { id: string; email: string }[] = []) {
  const calls: Call[] = []
  const client = {
    from(table: string) {
      const rows = data[table] ?? []
      let range: [number, number] | null = null
      let limit: number | null = null
      const builder = {
        select: () => builder,
        order: () => builder,
        range: (a: number, b: number) => {
          range = [a, b]
          return builder
        },
        limit: (n: number) => {
          limit = n
          return builder
        },
        insert: (part: Row[]) => {
          calls.push({ op: 'insert', table, rows: part })
          return Promise.resolve({ error: null })
        },
        upsert: (part: Row[]) => {
          calls.push({ op: 'upsert', table, rows: part })
          return Promise.resolve({ error: null })
        },
        delete: () => ({
          in: () => {
            calls.push({ op: 'delete', table })
            return Promise.resolve({ error: null })
          },
        }),
        then: (resolve: (value: unknown) => void) => {
          let out = rows
          if (range) out = rows.slice(range[0], range[1] + 1)
          if (limit !== null) out = rows.slice(0, limit)
          resolve({ data: out, error: null })
        },
      }
      return builder
    },
    auth: {
      admin: {
        getUserById: (id: string) => {
          const user = authUsers.find((u) => u.id === id)
          return Promise.resolve({ data: { user }, error: user ? null : { message: 'not found' } })
        },
        listUsers: () => Promise.resolve({ data: { users: authUsers }, error: null }),
      },
    },
  }
  return { client: client as unknown as SupabaseClient, calls }
}

const OLD_USER = 'user-old'
const NEW_USER = 'user-new'
const sample: Record<string, Row[]> = {
  households: [{ id: 'h1', name: 'Fake household' }],
  household_members: [{ household_id: 'h1', user_id: OLD_USER }],
  accounts: [{ id: 'a1', household_id: 'h1', type: 'checking', name: 'Fake' }],
  categories: [{ id: 'c1', household_id: 'h1', name: 'Fake category' }],
  budget_groups: [{ id: 'g1', household_id: 'h1', name: 'Fake group' }],
  transactions: [
    { id: 't1', household_id: 'h1', account_id: 'a1', amount_cents: -100, created_by: OLD_USER, month_entry_id: 'e1' },
    { id: 't2', household_id: 'h1', account_id: 'a1', amount_cents: -200, created_by: null, month_entry_id: null },
  ],
  month_entries: [{ id: 'e1', household_id: 'h1', transaction_id: 't1', created_by: OLD_USER }],
  recurring_items: [{ id: 'r1', household_id: 'h1', created_by: 'user-who-left' }],
}

async function sampleBackup(): Promise<BackupFile> {
  const { client } = fakeClient(sample, [{ id: OLD_USER, email: 'a@example.com' }])
  return buildBackup(client, latestMigration(), new Date('2026-12-09T10:30:00Z'))
}

describe('table list', () => {
  it('matches the tables the migrations leave behind', () => {
    const dir = migrationsDir()
    const created = new Set<string>()
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = readFileSync(join(dir, file), 'utf8')
      for (const m of sql.matchAll(/create table (?:if not exists )?public\.(\w+)/gi)) created.add(m[1]!)
      for (const m of sql.matchAll(/drop table (?:if exists )?public\.(\w+)/gi)) created.delete(m[1]!)
    }
    // Sign-up tables belong to no household and no client can read them (ADR-048, ADR-049): never backed up.
    // Feedback belongs to whoever sent it, not to the household (ADR-055).
    for (const table of ['invite_codes', 'admins', 'signup_settings', 'access_requests', 'feedback']) created.delete(table)
    expect([...created].sort()).toEqual([...TABLE_NAMES].sort())
  })
})

describe('browser export', () => {
  it('is written for the latest migration (bump SCHEMA_VERSION in src/domain/backup.ts after reviewing the new migration)', () => {
    expect(SCHEMA_VERSION).toBe(latestMigration())
  })

  it('produces a file restore accepts: same shape as the script, validated against the latest migration', async () => {
    const backup = await sampleBackup()
    const fromBrowser = { ...backup, schemaVersion: SCHEMA_VERSION }
    expect(validateBackup(fromBrowser, latestMigration())).toEqual([])
  })
})

describe('export', () => {
  it('has every table, matching counts, the schema version and the member emails', async () => {
    const backup = await sampleBackup()
    expect(Object.keys(backup.tables).sort()).toEqual([...TABLE_NAMES].sort())
    expect(backup.counts.transactions).toBe(2)
    expect(backup.counts.debts).toBe(0)
    expect(backup.schemaVersion).toBe(latestMigration())
    expect(backup.exportedAt).toBe('2026-12-09T10:30:00.000Z')
    expect(backup.users).toEqual([{ id: OLD_USER, email: 'a@example.com' }])
    expect(validateBackup(backup, latestMigration())).toEqual([])
  })

  it('reads past one page of rows', async () => {
    const many = Array.from({ length: 2500 }, (_, i) => ({ id: `t${i}`, household_id: 'h1' }))
    const { client } = fakeClient({ ...sample, transactions: many }, [{ id: OLD_USER, email: 'a@example.com' }])
    const backup = await buildBackup(client, latestMigration())
    expect(backup.counts.transactions).toBe(2500)
  })

  it('writes backups/backup-YYYY-MM-DD-HHmm.json', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'backup-test-'))
    const now = new Date(2026, 11, 9, 8, 5)
    const path = writeBackup(await sampleBackup(), dir, now)
    expect(backupFileName(now)).toBe('backup-2026-12-09-0805.json')
    expect(path).toBe(join(dir, 'backup-2026-12-09-0805.json'))
    expect(JSON.parse(readFileSync(path, 'utf8')).counts.households).toBe(1)
  })
})

describe('validation', () => {
  it('rejects another schema version, a missing table and a wrong count', async () => {
    const backup = await sampleBackup()
    const broken = { ...backup, schemaVersion: '0001_household.sql', counts: { ...backup.counts, accounts: 9 } }
    delete (broken.tables as Record<string, Row[]>).debts
    const problems = validateBackup(broken, latestMigration()).join('\n')
    expect(problems).toContain('Schema version mismatch')
    expect(problems).toContain('Missing table: debts')
    expect(problems).toContain('Count mismatch for accounts')
  })
})

describe('restore', () => {
  it('inserts in foreign-key order, remaps users and links transactions to entries last', async () => {
    const backup = await sampleBackup()
    const { client, calls } = fakeClient({}, [{ id: NEW_USER, email: 'A@example.com' }])
    await restoreBackup(client, backup, () => {})
    const inserts = calls.filter((c) => c.op === 'insert').map((c) => c.table)
    expect(inserts).toEqual(TABLE_NAMES.filter((name) => (sample[name] ?? []).length > 0))
    expect(calls.findIndex((c) => c.op === 'insert' && c.table === 'households')).toBeLessThan(
      calls.findIndex((c) => c.op === 'delete' && c.table === 'categories'),
    )
    expect(calls.findIndex((c) => c.op === 'delete' && c.table === 'categories')).toBeLessThan(
      calls.findIndex((c) => c.op === 'insert' && c.table === 'categories'),
    )
    expect(calls.find((c) => c.table === 'household_members' && c.op === 'insert')?.rows?.[0]?.user_id).toBe(NEW_USER)
    const txInsert = calls.find((c) => c.table === 'transactions' && c.op === 'insert')!.rows!
    expect(txInsert.find((r) => r.id === 't1')).toMatchObject({ created_by: NEW_USER, month_entry_id: null })
    const inserted = (table: string) => calls.find((c) => c.table === table && c.op === 'insert')?.rows?.[0]
    expect(inserted('month_entries')).toMatchObject({ created_by: NEW_USER })
    // Someone who is no longer a member is not in the file's users: the author becomes unknown.
    expect(inserted('recurring_items')).toMatchObject({ created_by: null })
    const last = calls[calls.length - 1]!
    expect(last).toMatchObject({ op: 'upsert', table: 'transactions' })
    expect(last.rows).toEqual([expect.objectContaining({ id: 't1', month_entry_id: 'e1', created_by: NEW_USER })])
    expect(calls.findIndex((c) => c.op === 'insert' && c.table === 'month_entries')).toBeLessThan(calls.length - 1)
  })

  it('refuses a project that already has rows and writes nothing', async () => {
    const backup = await sampleBackup()
    const { client, calls } = fakeClient({ accounts: [{ id: 'x' }] }, [{ id: NEW_USER, email: 'a@example.com' }])
    await expect(restoreBackup(client, backup, () => {})).rejects.toThrow(/accounts already has rows/)
    expect(calls).toEqual([])
  })

  it('asks for the auth user to be created first and writes nothing', async () => {
    const backup = await sampleBackup()
    const { client, calls } = fakeClient({}, [])
    await expect(restoreBackup(client, backup, () => {})).rejects.toThrow(RestoreError)
    expect(calls).toEqual([])
  })
})

describe('runRestore', () => {
  async function writeSample(): Promise<string> {
    const file = join(mkdtempSync(join(tmpdir(), 'backup-test-')), 'b.json')
    writeFileSync(file, JSON.stringify(await sampleBackup()))
    return file
  }

  it('dry run validates, prints counts and never connects', async () => {
    const getClient = vi.fn()
    const lines: string[] = []
    await runRestore({ file: await writeSample(), dryRun: true, getClient, log: (l) => lines.push(l) })
    expect(getClient).not.toHaveBeenCalled()
    expect(lines.join('\n')).toContain('transactions')
    expect(lines.join('\n')).toContain('nothing was changed')
  })

  it('dry run still rejects an invalid file', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'backup-test-')), 'bad.json')
    writeFileSync(file, JSON.stringify({ tables: {} }))
    await expect(runRestore({ file, dryRun: true, getClient: vi.fn() })).rejects.toThrow(/Invalid backup/)
  })
})

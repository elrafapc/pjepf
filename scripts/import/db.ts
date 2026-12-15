// The history import's database side (T21): reads the household's state live and calls the two
// functions of migration 0023. Uses SUPABASE_SECRET_KEY, read from .env.local and nowhere else (not
// the shell environment), so the key never has to be exported or typed. Local only (ADR-011).
import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Row } from '../../src/domain/backup.ts'
import { compareMonths, type Month } from '../../src/domain/month.ts'
import { accountFromRow, BATCH_TABLES, isHistoryBatch, movementFromRow, START_SOURCES, type AppState } from './appState.ts'
import type { HistoryDb, HistoryPayload, ImportResult, UndoResult } from './write.ts'

const PAGE = 1000

export function secretEnv(path = '.env.local'): { url: string; secretKey: string } {
  if (!existsSync(path)) throw new Error(`${path} not found: the write mode reads VITE_SUPABASE_URL and SUPABASE_SECRET_KEY from it`)
  const env = parseEnv(readFileSync(path, 'utf8')) as Record<string, string | undefined>
  const url = env.VITE_SUPABASE_URL
  const secretKey = env.SUPABASE_SECRET_KEY
  if (!url || !secretKey) throw new Error(`${path} has no VITE_SUPABASE_URL or SUPABASE_SECRET_KEY`)
  return { url, secretKey }
}

/** Every row of a household's table, page by page (PostgREST caps a response at 1000 rows). */
async function readAll(client: SupabaseClient, table: string, columns: string, householdId: string): Promise<Row[]> {
  const rows: Row[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client.from(table).select(columns).eq('household_id', householdId).order('id').range(from, from + PAGE - 1)
    if (error) throw new Error(`Could not read ${table}: ${error.message}`)
    rows.push(...((data ?? []) as unknown as Row[]))
    if (!data || data.length < PAGE) return rows
  }
}

/** A failed RPC as one line: the function's code word (e.g. balance_changed) and its detail. */
function rpcError(error: { message: string; details?: string | null; hint?: string | null }): Error {
  return new Error([error.message, error.details].filter(Boolean).join(' — '))
}

export function supabaseHistoryDb(client?: SupabaseClient): HistoryDb {
  const db =
    client ??
    (() => {
      const { url, secretKey } = secretEnv()
      return createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    })()

  return {
    async readState(householdId) {
      const household = await db.from('households').select('id').eq('id', householdId).maybeSingle()
      if (household.error) throw new Error(`Could not read the household: ${household.error.message}`)
      const accounts = await readAll(db, 'accounts', '*', householdId)
      const transactions = await readAll(db, 'transactions', 'id, account_id, amount_cents, type, invoice_month, import_batch', householdId)

      let startMonth: Month | null = null
      for (const [table, column] of START_SOURCES) {
        const { data, error } = await db.from(table).select(column).eq('household_id', householdId).order(column).limit(1).maybeSingle()
        if (error) throw new Error(`Could not read the first month: ${error.message}`)
        const month = (data as Record<string, Month | null> | null)?.[column] ?? null
        if (month && (startMonth === null || compareMonths(month, startMonth) < 0)) startMonth = month
      }

      let importedRows = transactions.filter((row) => isHistoryBatch(row.import_batch)).length
      for (const table of [...BATCH_TABLES.filter((t) => t !== 'transactions'), 'import_batches']) {
        let query = db.from(table).select('household_id', { count: 'exact', head: true }).eq('household_id', householdId)
        if (table !== 'import_batches') query = query.like('import_batch', 'history-%')
        const { count, error } = await query
        if (error) throw new Error(`Could not look for earlier batches in ${table}: ${error.message}`)
        importedRows += count ?? 0
      }

      const state: AppState = { startMonth, accounts: accounts.map(accountFromRow), movements: transactions.map(movementFromRow), importedRows }
      return { exists: household.data !== null, state }
    },

    async importBatch(payload: HistoryPayload) {
      const { data, error } = await db.rpc('import_history_batch', { payload })
      if (error) throw rpcError(error)
      return data as ImportResult
    },

    async undoBatch(householdId, batchId) {
      const { data, error } = await db.rpc('undo_history_batch', { p_household: householdId, p_batch: batchId })
      if (error) throw rpcError(error)
      return data as UndoResult
    },
  }
}

// Reads every app table through any Supabase client: the secret-key client of `npm run backup`, or
// the signed-in user's client in the app (RLS then limits it to the household). It takes the client
// as an argument, so it never imports the app's own client (ADR-004 stays intact for the UI).
import type { SupabaseClient } from '@supabase/supabase-js'
import { TABLES, type Row, type TableSpec } from '../domain/backup.ts'

const PAGE_SIZE = 1000

async function fetchAll(client: SupabaseClient, spec: TableSpec): Promise<Row[]> {
  const rows: Row[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = client.from(spec.name).select('*')
    for (const column of spec.orderBy) query = query.order(column)
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1)
    if (error) throw new Error(`Could not read ${spec.name}: ${error.message}`)
    rows.push(...((data ?? []) as Row[]))
    if (!data || data.length < PAGE_SIZE) return rows
  }
}

export async function readTables(client: SupabaseClient): Promise<Record<string, Row[]>> {
  const tables: Record<string, Row[]> = {}
  for (const spec of TABLES) tables[spec.name] = await fetchAll(client, spec)
  return tables
}

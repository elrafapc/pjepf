import { describe, expect, it } from 'vitest'
import { ACCOUNT_TYPES, BUDGET_GROUPS, ENTRY_STATUSES, ITEM_KINDS, TRANSACTION_TYPES } from './types.ts'

const files = import.meta.glob<string>('/supabase/migrations/0002_finance.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const sql = Object.values(files)[0] ?? ''

/** Values of every `check (<column> in (...))` constraint on that column. */
function checkValues(column: string): string[][] {
  const pattern = new RegExp(`check \\(${column} in \\(([^)]*)\\)\\)`, 'g')
  return [...sql.matchAll(pattern)].map((m) => [...(m[1] ?? '').matchAll(/'([^']+)'/g)].map((v) => v[1] ?? ''))
}

describe('finance types mirror the migration', () => {
  it('finds the migration', () => {
    expect(sql).toContain('create table public.transactions')
  })

  it.each([
    ['kind', ITEM_KINDS],
    ['status', ENTRY_STATUSES],
    ['budget_group', BUDGET_GROUPS],
  ] as const)('%s check constraints match', (column, values) => {
    const found = checkValues(column)
    expect(found.length).toBeGreaterThan(0)
    for (const list of found) expect(list).toEqual([...values])
  })

  // accounts.type and transactions.type share the column name.
  it('type check constraints match accounts and transactions', () => {
    const lists = checkValues('type')
    expect(lists).toHaveLength(2)
    expect(lists).toContainEqual([...ACCOUNT_TYPES])
    expect(lists).toContainEqual([...TRANSACTION_TYPES])
  })
})

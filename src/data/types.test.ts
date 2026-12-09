import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_TYPES,
  AMOUNT_TYPES,
  BUDGET_GROUPS,
  ENTRY_STATUSES,
  ITEM_KINDS,
  OUTFLOW_GROUPS,
  PERCENT_BASES,
  TRANSACTION_TYPES,
} from './types.ts'

const files = import.meta.glob<string>('/supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const migration = (name: string) => Object.entries(files).find(([path]) => path.endsWith(name))?.[1] ?? ''
const finance = migration('0002_finance.sql')
const percentItems = migration('0005_percent_items.sql')

/** Values of every `check (<column> in (...))` constraint on that column. */
function checkValues(sql: string, column: string): string[][] {
  const pattern = new RegExp(`check \\(${column} in \\(([^)]*)\\)\\)`, 'g')
  return [...sql.matchAll(pattern)].map((m) => [...(m[1] ?? '').matchAll(/'([^']+)'/g)].map((v) => v[1] ?? ''))
}

describe('finance types mirror the migrations', () => {
  it('finds the migrations', () => {
    expect(finance).toContain('create table public.transactions')
    expect(percentItems).toContain('alter table public.recurring_items')
  })

  it.each([
    ['kind', ITEM_KINDS],
    ['status', ENTRY_STATUSES],
  ] as const)('%s check constraints match', (column, values) => {
    const found = checkValues(finance, column)
    expect(found.length).toBeGreaterThan(0)
    for (const list of found) expect(list).toEqual([...values])
  })

  // accounts.type and transactions.type share the column name.
  it('type check constraints match accounts and transactions', () => {
    const lists = checkValues(finance, 'type')
    expect(lists).toHaveLength(2)
    expect(lists).toContainEqual([...ACCOUNT_TYPES])
    expect(lists).toContainEqual([...TRANSACTION_TYPES])
  })

  it('budget_percentages groups match the latest constraint (0005 renames tithe_offering)', () => {
    const lists = checkValues(percentItems, 'budget_group')
    expect(lists).toContainEqual([...BUDGET_GROUPS])
  })

  it('percent item columns match (0005)', () => {
    expect(checkValues(percentItems, 'amount_type')).toEqual([[...AMOUNT_TYPES]])
    expect(checkValues(percentItems, 'base')).toEqual([[...PERCENT_BASES]])
    // recurring_items and month_entries outflow groups; the third list is budget_percentages.
    const groups = checkValues(percentItems, 'budget_group')
    expect(groups.filter((list) => list.length === OUTFLOW_GROUPS.length)).toEqual([[...OUTFLOW_GROUPS], [...OUTFLOW_GROUPS]])
  })
})

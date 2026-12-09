import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_TYPES,
  AMOUNT_TYPES,
  BUDGET_GROUP_KINDS,
  BUDGET_VALUE_TYPES,
  ENTRY_STATUSES,
  ITEM_KINDS,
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
const budgetGroups = migration('0006_budget_groups.sql')
const businessAccount = migration('0007_business_account.sql')

/** Values of every `check (<column> in (...))` constraint on that column. */
function checkValues(sql: string, column: string): string[][] {
  const pattern = new RegExp(`check \\(${column} in \\(([^)]*)\\)\\)`, 'g')
  return [...sql.matchAll(pattern)].map((m) => [...(m[1] ?? '').matchAll(/'([^']+)'/g)].map((v) => v[1] ?? ''))
}

describe('finance types mirror the migrations', () => {
  it('finds the migrations', () => {
    expect(finance).toContain('create table public.transactions')
    expect(percentItems).toContain('alter table public.recurring_items')
    expect(budgetGroups).toContain('create table public.budget_groups')
  })

  it.each([
    ['kind', ITEM_KINDS],
    ['status', ENTRY_STATUSES],
  ] as const)('%s check constraints match', (column, values) => {
    const found = checkValues(finance, column)
    expect(found.length).toBeGreaterThan(0)
    for (const list of found) expect(list).toEqual([...values])
  })

  // accounts.type and transactions.type share the column name; 0007 replaced the accounts one.
  it('type check constraints match accounts (0007) and transactions', () => {
    const lists = checkValues(finance, 'type')
    expect(lists).toHaveLength(2)
    expect(lists).toContainEqual([...TRANSACTION_TYPES])
    expect(checkValues(businessAccount, 'type')).toEqual([[...ACCOUNT_TYPES]])
  })

  it('percent item columns match (0005)', () => {
    expect(checkValues(percentItems, 'amount_type')).toEqual([[...AMOUNT_TYPES]])
    expect(checkValues(percentItems, 'base')).toEqual([[...PERCENT_BASES]])
  })

  it('budget group columns match (0006)', () => {
    expect(checkValues(budgetGroups, 'kind')).toEqual([[...BUDGET_GROUP_KINDS]])
    expect(checkValues(budgetGroups, 'default_type')).toEqual([[...BUDGET_VALUE_TYPES]])
    expect(checkValues(budgetGroups, 'value_type')).toEqual([[...BUDGET_VALUE_TYPES]])
  })
})

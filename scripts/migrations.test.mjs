// Migration 0014 (zeroed budget defaults) must only change how new households are seeded:
// existing households keep their groups and month values untouched.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(resolve('supabase/migrations/0014_zero_budget_defaults.sql'), 'utf8')
/** The SQL outside function bodies ($$ … $$) and comments: what runs against existing rows. */
const topLevel = sql
  .replace(/\$\$[\s\S]*?\$\$/g, '')
  .replace(/--.*$/gm, '')
  .toLowerCase()

describe('0014_zero_budget_defaults', () => {
  it('changes no existing row', () => {
    expect(topLevel).not.toMatch(/\b(insert|update|delete|truncate|drop|alter)\b/)
    expect(topLevel).not.toMatch(/\bselect\b/)
  })

  it('seeds every group at zero, with no envelope', () => {
    const seed = /seed_budget_groups\(target_household_id[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(sql)?.[1] ?? ''
    const values = [...seed.matchAll(/\('([^']+)', '\w+', '\w+', (\w+)(?:::bigint)?, \d\)/g)].map((m) => [m[1], m[2]])
    expect(values).toEqual([
      ['Fixos', '0'],
      ['Cartões', '0'],
      ['Dia a dia', 'daily_cents'],
      ['Poupança', '0'],
      ['Outros', '0'],
    ])
    expect(sql).toMatch(/perform public\.seed_budget_groups\(new\.id, 0\);/)
  })
})

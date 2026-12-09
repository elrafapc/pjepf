import { describe, expect, it } from 'vitest'
import { findViolations, isForbidden } from './check-private.mjs'

describe('check-private', () => {
  it.each([
    'data/anything.txt',
    'NEW_FINANCE_SHEET.xlsx',
    'reports/old.xls',
    'export.csv',
    'sheet.ods',
    'bank/statement.OFX',
    '.env',
    '.env.local',
    'nested/.env.production',
    'supabase/.temp/project-ref',
    'backups/backup-2026-12-09-1030.json',
  ])('flags %s', (path) => {
    expect(isForbidden(path)).toBe(true)
  })

  it.each([
    '.env.example',
    'scripts/import/fixtures/sample.xlsx',
    'scripts/import/fixtures/expected.csv',
    'src/App.tsx',
    'README.md',
  ])('allows %s', (path) => {
    expect(isForbidden(path)).toBe(false)
  })

  it('returns only the violating paths', () => {
    expect(findViolations(['src/main.tsx', 'data/x.csv', '.env.example'])).toEqual(['data/x.csv'])
  })
})

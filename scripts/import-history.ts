#!/usr/bin/env node
// History import, DRY RUN only (T20, ADR-060). Reads the household's spreadsheet (kept under data/,
// never in Git), builds in memory the records the app would get, validates them, compares them with
// the sheet's own totals and prints a summary. Nothing is written anywhere and no database is read:
// what the app already holds comes from a backup file (`npm run backup`), when one is given.
// Write mode is T21 (designed in TASKS.md); it alone will read SUPABASE_SECRET_KEY, from .env.local.
//
//   node scripts/import-history.ts <file.xlsx> [--map data/import-map.json] [--backup backups/<file>.json]
//                                  [--app-start YYYY-MM] [--redact] [--names] [--verbose]
//
// --map       labels → income kind / card (JSON under data/; default data/import-map.json)
// --backup    a backup file: gives the app's first month with data (the cutoff) and its accounts
// --app-start the app's first month with data, when there is no backup at hand
// --redact    prints "R$ •••" instead of amounts       --names   prints item names (your terminal only)
// --verbose   lists every skipped and pending row
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { formatBRL } from '../src/domain/money.ts'
import { isMonth, monthLabel, type Month } from '../src/domain/month.ts'
import { accountNeeds, appStateFromBackup, type AccountNeeds, type AppState } from './import/appState.ts'
import { readYearSheet, type RawMonth } from './import/layout.ts'
import {
  mapMonths,
  mergeStatements,
  type BalanceGap,
  PENDING,
  validateRecords,
  type ImportMap,
  type ImportRecord,
  type PendingReason,
  type RecordType,
  type Skipped,
} from './import/mapping.ts'
import { reconcile, type Mismatch } from './import/reconcile.ts'
import { readWorkbook } from './import/xlsx.ts'

export const YEARS = [2024, 2025, 2026]
const DEFAULT_MAP = 'data/import-map.json'

export type Analysis = {
  months: RawMonth[]
  records: ImportRecord[]
  skipped: Skipped[]
  outOfPeriod: Month[]
  /** Months the app already has data for (from its first month on): never imported. */
  alreadyInApp: Month[]
  /** The app's first month with data; null = empty app or unknown (see `appKnown`). */
  appStart: Month | null
  appKnown: boolean
  needs: AccountNeeds | null
  mergedStatements: number
  /** Months where two rows of one card were added into one statement. */
  collisions: { month: Month; card: string }[]
  /** Month-end balances left out: no "Mês Anterior" in the next month, or empty, or zero. */
  balanceGaps: BalanceGap[]
  problems: string[]
  errors: string[]
  mismatches: Mismatch[]
}

export type AnalyzeOptions = {
  map?: ImportMap
  /** From a backup file; or only the start month (`--app-start`). Missing = unknown. */
  app?: AppState | { startMonth: Month | null }
}

export function analyze(file: Buffer, options: AnalyzeOptions = {}): Analysis {
  const workbook = readWorkbook(file)
  const problems: string[] = []
  const months: RawMonth[] = []
  for (const year of YEARS) {
    const sheet = workbook.sheets.find((s) => s.name.trim() === String(year))
    if (!sheet) {
      problems.push(`sheet "${year}" not found`)
      continue
    }
    const layout = readYearSheet(sheet, year)
    months.push(...layout.months)
    problems.push(...layout.problems)
  }
  const appStart = options.app?.startMonth ?? null
  const mapped = mapMonths(months, options.map ?? {}, appStart)
  const { records, collisions } = mergeStatements(mapped.records)
  const accounts = options.app && 'accounts' in options.app ? options.app.accounts : null
  if (options.app && 'importedRows' in options.app && options.app.importedRows > 0) {
    problems.push(`the app already holds ${options.app.importedRows} imported transaction(s): a history import ran before`)
  }
  return {
    months,
    records,
    skipped: mapped.skipped,
    outOfPeriod: mapped.outOfPeriod,
    alreadyInApp: mapped.alreadyInApp,
    appStart,
    appKnown: options.app !== undefined,
    needs: accounts ? accountNeeds(records, accounts) : null,
    mergedStatements: mapped.records.length - records.length,
    collisions,
    balanceGaps: mapped.balanceGaps,
    problems,
    errors: validateRecords(records),
    mismatches: reconcile(months, records),
  }
}

export type ReportFlags = { redact?: boolean; names?: boolean; verbose?: boolean }

const COLUMNS: { title: string; type: RecordType }[] = [
  { title: 'Receita PJ', type: 'business_revenue' },
  { title: 'Custos PJ', type: 'business_cost' },
  { title: 'Renda PF', type: 'personal_income' },
  { title: 'Fixas', type: 'fixed' },
  { title: 'Faturas', type: 'card_statement' },
  { title: 'Outras saídas', type: 'other_outflow' },
  { title: 'À vista', type: 'cash_spending' },
  { title: 'Saldo reserva', type: 'savings_balance' },
]

function monthList(months: Month[]): string {
  if (!months.length) return 'none'
  return months.length > 3 ? `${monthLabel(months[0]!)}–${monthLabel(months.at(-1)!)} (${months.length})` : months.map(monthLabel).join(', ')
}

export function formatReport(analysis: Analysis, flags: ReportFlags = {}): string {
  const money = (cents: number | null) => (cents === null ? '—' : flags.redact ? 'R$ •••' : formatBRL(cents))
  const named = (source: string, name?: string) => (flags.names && name ? `${source} "${name}"` : source)
  const lines: string[] = []
  const { records, skipped } = analysis
  const monthsIn = [...new Set(records.map((r) => r.month))].sort()

  lines.push('DRY RUN — nothing is written. Amounts below are for your terminal only.', '')
  if (analysis.problems.length) lines.push('Problems:', ...analysis.problems.map((p) => `  ! ${p}`), '')

  // Overlap with what the app already holds: only months before its first month are imported.
  if (!analysis.appKnown) {
    lines.push('App cutoff: UNKNOWN — pass --backup <file> (from `npm run backup`) or --app-start YYYY-MM.')
    lines.push('  Until then every month up to nov/2026 is shown; the write step reads the cutoff itself.')
  } else if (analysis.appStart === null) {
    lines.push('App cutoff: the app has no data yet, so every month up to nov/2026 is imported.')
  } else {
    lines.push(`App cutoff: the app's first month with data is ${monthLabel(analysis.appStart)}; only earlier months are imported.`)
  }
  const planMonths = [...new Set(records.filter((r) => r.type !== 'savings_balance').map((r) => r.month))].sort()
  const balanceMonths = records.filter((r) => r.type === 'savings_balance').map((r) => r.month).sort()
  lines.push(
    `Months imported: ${monthList(planMonths)} · month-end balances: ${monthList(balanceMonths)}`,
    `Months left out, already in the app: ${monthList(analysis.alreadyInApp)}`,
    `Months left out, outside jan/2024–nov/2026 (ADR-023): ${monthList(analysis.outOfPeriod)}`,
    `Records: ${records.length} · pending: ${records.filter((r) => r.pending).length} · rows skipped: ${skipped.length}` +
      (analysis.mergedStatements ? ` · statements merged (same card, same month): ${analysis.mergedStatements}` : ''),
    '',
  )

  if (analysis.needs) {
    const { missingCards, missingChecking, missingEmergencyFund } = analysis.needs
    if (!missingCards.length && !missingChecking && !missingEmergencyFund) lines.push('Accounts: every account the import needs exists.')
    else {
      lines.push('Accounts the household does not have (created only by write mode with --create-accounts):')
      missingCards.forEach((name, i) => lines.push(`  - card ${flags.names ? `"${name}"` : `#${i + 1} (--names shows it)`}`))
      if (missingChecking) lines.push('  - conta corrente (pays the imported statements)')
      if (missingEmergencyFund) lines.push('  - a savings box marked as the emergency fund (holds the month-end balances)')
    }
  } else {
    lines.push('Accounts: not checked (needs --backup).')
  }
  lines.push('')

  // Per month: counts and totals by kind.
  const header = ['Mês', 'Reg.', 'Pend.', 'Pul.', ...COLUMNS.map((c) => c.title), 'Lucro PJ']
  const table: string[][] = [header]
  for (const month of monthsIn) {
    const own = records.filter((r) => r.month === month)
    const total = (type: RecordType) => own.filter((r) => r.type === type).reduce((a, r) => a + r.amountCents, 0)
    table.push([
      monthLabel(month),
      String(own.length),
      String(own.filter((r) => r.pending).length),
      String(skipped.filter((s) => s.month === month).length),
      ...COLUMNS.map((c) => (c.type === 'savings_balance' && !own.some((r) => r.type === c.type) ? '—' : money(total(c.type)))),
      money(total('business_revenue') - total('business_cost')),
    ])
  }
  const widths = header.map((_, i) => Math.max(...table.map((row) => row[i]!.length)))
  for (const row of table) lines.push('  ' + row.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]!) : cell.padStart(widths[i]!))).join('  '))
  lines.push('')

  lines.push('Per type:')
  for (const type of [...new Set(records.map((r) => r.type))]) {
    const own = records.filter((r) => r.type === type)
    const sum = type === 'savings_balance' ? null : own.reduce((a, r) => a + r.amountCents, 0)
    lines.push(`  ${type.padEnd(18)} ${String(own.length).padStart(4)}  ${sum === null ? '(month-end balances)' : money(sum)}`)
  }
  const cards = [...new Set(records.flatMap((r) => (r.card ? [r.card] : [])))]
  const cardName = (card: string) => (flags.names ? `"${card}"` : `#${cards.indexOf(card) + 1}`)
  cards.forEach((card) => {
    const own = records.filter((r) => r.card === card)
    lines.push(`    card ${cardName(card)}: ${own.length} statements, ${money(own.reduce((a, r) => a + r.amountCents, 0))}`)
  })
  lines.push('')

  // Which rule of the map chose each statement's card: counts only.
  const branches = new Map<string, number>()
  for (const r of records) {
    if (r.type !== 'card_statement') continue
    const key = `${r.cardBranch ?? '?'} → card ${cardName(r.card ?? '')}`
    branches.set(key, (branches.get(key) ?? 0) + 1)
  }
  const labels = [...new Set([...branches.keys()].map((k) => k.split('#')[0]!))]
  lines.push('Card rules used (label in the map # rule number):')
  for (const [key, count] of [...branches].sort(([a], [b]) => a.localeCompare(b))) {
    const label = key.split('#')[0]!
    const shown = flags.names ? `"${label.toLowerCase()}"` : `label ${labels.indexOf(label) + 1}`
    lines.push(`  ${String(count).padStart(4)}  ${shown}#${key.slice(label.length + 1)}`)
  }
  lines.push(
    analysis.collisions.length
      ? `Statements of one card in one month, added together: ${analysis.collisions.map((c) => `${monthLabel(c.month)} card ${cardName(c.card)}`).join(', ')}`
      : 'Statements of one card in one month: none collide.',
    '',
  )

  const gaps = analysis.balanceGaps
  lines.push(
    `Emergency-fund month-end balances ("Mês Anterior" of the next month): ${records.filter((r) => r.type === 'savings_balance').length} read` +
      (gaps.length ? `, ${gaps.length} left out` : ', none left out'),
  )
  for (const reason of ['missing', 'empty', 'zero'] as const) {
    const own = gaps.filter((g) => g.reason === reason)
    if (own.length) lines.push(`  ${own.length} ${reason}: ${own.map((g) => monthLabel(g.month)).join(', ')}`)
  }
  lines.push('')

  const copies = skipped.filter((s) => s.reason.startsWith('copy of the'))
  lines.push(
    "Fixed rows skipped as a copy of another block's total, per year: " +
      YEARS.map((year) => `${year}: ${copies.filter((s) => s.month.startsWith(`${year}-`)).length}`).join(' · '),
    '',
  )

  lines.push('Rows skipped, by reason:')
  const reasons = new Map<string, Skipped[]>()
  for (const s of skipped) reasons.set(s.reason, [...(reasons.get(s.reason) ?? []), s])
  for (const [reason, list] of reasons) {
    lines.push(`  ${String(list.length).padStart(4)}  ${reason}`)
    if (flags.verbose) lines.push(`        ${list.map((s) => s.source).join(', ')}`)
  }
  lines.push('')

  const pending = records.filter((r) => r.pending)
  if (!pending.length) lines.push('Pending: none — every row is covered by the rules and the map.')
  else {
    lines.push('Pending (the write step refuses to run while any is left):')
    for (const reason of Object.keys(PENDING) as PendingReason[]) {
      const own = pending.filter((r) => r.pending === reason)
      if (!own.length) continue
      lines.push(`  ${own.length}  ${PENDING[reason]}`)
      if (flags.verbose || flags.names) lines.push(`        ${own.map((r) => named(r.source, r.name)).join(', ')}`)
    }
  }
  lines.push('')

  lines.push(analysis.errors.length ? `Validation: ${analysis.errors.length} problem(s)` : 'Validation: OK (integer cents, months on day 1, statements by due month, one per card and month)')
  for (const error of analysis.errors) lines.push(`  ! ${error}`)
  lines.push('')

  const months = [...new Set(analysis.mismatches.map((m) => m.month))]
  lines.push(months.length ? `Reconciliation: ${months.length} month(s) do not match the sheet's totals` : "Reconciliation: every imported block matches the sheet's totals")
  for (const m of analysis.mismatches) {
    lines.push(
      `  ${monthLabel(m.month)}  ${m.check}: sheet ${money(m.sheetCents)} · read ${money(m.computedCents)}` +
        (m.sheetCents !== null ? ` · diff ${money(m.computedCents - m.sheetCents)}` : '') +
        (m.note ? `  (${m.note})` : ''),
    )
  }
  return lines.join('\n')
}

function option(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name)
  return index >= 0 ? argv[index + 1] : undefined
}

export function main(argv: string[]): number {
  const valued = new Set(['--map', '--backup', '--app-start'])
  const flags = new Set(argv.filter((a) => a.startsWith('--')))
  const positional = argv.filter((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1] ?? ''))
  if (flags.has('--write') || flags.has('--create-accounts')) {
    console.error('Write mode is not implemented yet (T21). This script only does a dry run.')
    return 2
  }
  const file = positional[0]
  if (!file) {
    console.error('Usage: node scripts/import-history.ts <file.xlsx> [--map data/import-map.json] [--backup <file>] [--app-start YYYY-MM] [--redact] [--names] [--verbose]')
    return 2
  }
  const mapPath = option(argv, '--map') ?? (existsSync(DEFAULT_MAP) ? DEFAULT_MAP : undefined)
  const map = mapPath ? (JSON.parse(readFileSync(mapPath, 'utf8')) as ImportMap) : {}

  let app: AnalyzeOptions['app']
  const backup = option(argv, '--backup')
  const appStart = option(argv, '--app-start')
  if (backup) app = appStateFromBackup(JSON.parse(readFileSync(backup, 'utf8')) as Parameters<typeof appStateFromBackup>[0])
  else if (appStart) {
    const month = `${appStart}-01`
    if (!isMonth(month)) {
      console.error(`--app-start must be YYYY-MM, got "${appStart}"`)
      return 2
    }
    app = { startMonth: month }
  }

  const analysis = analyze(readFileSync(file), { map, ...(app ? { app } : {}) })
  console.log(formatReport(analysis, { redact: flags.has('--redact'), names: flags.has('--names'), verbose: flags.has('--verbose') }))
  return analysis.problems.length || analysis.errors.length ? 1 : 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))

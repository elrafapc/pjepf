#!/usr/bin/env node
// History import (T20 dry run, T21 write mode; ADR-060). Reads the household's spreadsheet (kept under
// data/, never in Git), builds in memory the records the app would get, validates them, compares them
// with the sheet's own totals and prints a summary plus the write plan and its checks. A dry run
// (the default) writes nothing: the household's state comes from a backup file (`npm run backup`) or,
// with --household and no --backup, is read live. --write sends the whole import to the database as
// ONE operation (import_history_batch, migration 0023) after you type IMPORTAR <N> MESES; --undo
// removes a batch whole. Only the live modes read SUPABASE_SECRET_KEY, from .env.local.
//
//   node scripts/import-history.ts <file.xlsx> [--map data/import-map.json] [--backup backups/<file>.json]
//                                  [--household <uuid>] [--app-start YYYY-MM] [--redact] [--names] [--verbose]
//   node scripts/import-history.ts <file.xlsx> --write --household <uuid> [--create-accounts] [--map …]
//   node scripts/import-history.ts --undo <batch> --household <uuid>
//
// --map       labels → income kind / card, and the days of cards to create (JSON under data/)
// --backup    a backup file: the household's first month with data (the cutoff) and its accounts
// --household the household to plan for (required with a backup that holds several, and to write)
// --app-start the app's first month with data, when there is no backup at hand (no write plan)
// --redact    prints "R$ •••" instead of amounts       --names   prints item and card names
// --verbose   lists every skipped and pending row
import { existsSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { formatBRL } from '../src/domain/money.ts'
import { isMonth, monthLabel, type Month } from '../src/domain/month.ts'
import { accountNeeds, appStateFromBackup, backupHouseholds, type AccountNeeds, type AppState } from './import/appState.ts'
import { supabaseHistoryDb } from './import/db.ts'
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
import { batchIdentity, buildPayload, formatPlan, runUndo, runWrite, simulate, type Confirm, type HistoryDb, type Out } from './import/write.ts'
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
  /** Month-end balances left out: no "Mês Anterior" in the next month, or an empty cell. */
  balanceGaps: BalanceGap[]
  /** Month-end balances of R$ 0,00: real (the box was emptied), imported as zero. */
  zeroBalances: Month[]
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
    problems.push(`the household already holds ${options.app.importedRows} row(s) of an earlier history import: run --undo <batch> first`)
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
    zeroBalances: mapped.zeroBalances,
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
      const numbered = [...new Set(records.flatMap((r) => (r.card ? [r.card] : [])))]
      missingCards.forEach((name) => lines.push(`  - card ${flags.names ? `"${name}"` : `#${numbered.indexOf(name) + 1} (--names shows it)`}`))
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
  for (const reason of ['missing', 'empty'] as const) {
    const own = gaps.filter((g) => g.reason === reason)
    if (own.length) lines.push(`  ${own.length} ${reason}: ${own.map((g) => monthLabel(g.month)).join(', ')}`)
  }
  if (analysis.zeroBalances.length) {
    lines.push(`  ${analysis.zeroBalances.length} at R$ 0,00 (imported as zero): ${analysis.zeroBalances.map(monthLabel).join(', ')}`)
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const USAGE =
  'Usage: node scripts/import-history.ts <file.xlsx> [--map <file>] [--backup <file> | --app-start YYYY-MM] [--household <uuid>] [--redact] [--names] [--verbose]\n' +
  '       node scripts/import-history.ts <file.xlsx> --write --household <uuid> [--create-accounts] [--map <file>]\n' +
  '       node scripts/import-history.ts --undo <batch> --household <uuid>'

/** Asks on the terminal; with no terminal (a pipe, CI) it refuses, so a write can't be scripted. */
export const terminalConfirm: Confirm = async (question, expected) => {
  if (!process.stdin.isTTY) {
    console.error('No terminal: the confirmation must be typed by a person. Nothing written.')
    return false
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return (await rl.question(question)).trim() === expected
  } finally {
    rl.close()
  }
}

export type MainDeps = {
  db?: () => HistoryDb
  confirm?: Confirm
  readFile?: (path: string) => Buffer
  out?: Out
}

export async function main(argv: string[], deps: MainDeps = {}): Promise<number> {
  const out = deps.out ?? ((line: string) => console.log(line))
  const fail = (message: string, code = 2) => {
    console.error(message)
    return code
  }
  const read = deps.readFile ?? ((path: string) => readFileSync(path))
  const valued = new Set(['--map', '--backup', '--app-start', '--household', '--undo'])
  const flags = new Set(argv.filter((a) => a.startsWith('--')))
  const positional = argv.filter((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1] ?? ''))
  const report = { redact: flags.has('--redact'), names: flags.has('--names'), verbose: flags.has('--verbose') }
  const household = option(argv, '--household')
  if (household !== undefined && !UUID.test(household)) return fail(`--household must be a uuid, got "${household}"`)
  const db = () => (deps.db ?? (() => supabaseHistoryDb()))()
  const confirm = deps.confirm ?? terminalConfirm

  if (flags.has('--undo')) {
    const batch = option(argv, '--undo')
    if (!batch || !/^history-[0-9a-f]{12}$/.test(batch) || !household) return fail(USAGE)
    return runUndo({ db: db(), confirm, out }, household, batch, report)
  }
  const write = flags.has('--write')
  if (flags.has('--create-accounts') && !write) return fail('--create-accounts only goes with --write.')
  const file = positional[0]
  if (!file) return fail(USAGE)
  if (write && !household) return fail('--write needs --household <uuid>.')
  if (write && (flags.has('--backup') || flags.has('--app-start'))) {
    return fail('--write reads the household live from the database; drop --backup and --app-start.')
  }

  const mapPath = option(argv, '--map') ?? (existsSync(DEFAULT_MAP) ? DEFAULT_MAP : undefined)
  const mapBytes = mapPath ? read(mapPath) : null
  const map = mapBytes ? (JSON.parse(mapBytes.toString('utf8')) as ImportMap) : {}

  // The household's state: live (write, or --household without a backup), a backup file, or a month only.
  let app: AnalyzeOptions['app']
  let householdId = household ?? null
  let live: HistoryDb | null = null
  const backup = option(argv, '--backup')
  const appStart = option(argv, '--app-start')
  if (write || (household && !backup && !appStart)) {
    live = db()
    const { exists, state } = await live.readState(household!)
    if (!exists) return fail(`Household ${household} not found.`, 1)
    app = state
  } else if (backup) {
    const content = JSON.parse(read(backup).toString('utf8')) as Parameters<typeof appStateFromBackup>[0]
    const households = backupHouseholds(content)
    if (household && !households.includes(household)) return fail(`Household ${household} is not in ${backup}.`, 1)
    if (!household && households.length > 1) {
      return fail(`${backup} holds ${households.length} households: pass --household <uuid> (one of ${households.join(', ')}).`)
    }
    householdId = household ?? households[0] ?? null
    app = appStateFromBackup(content, householdId ?? undefined)
  } else if (appStart) {
    const month = `${appStart}-01`
    if (!isMonth(month)) return fail(`--app-start must be YYYY-MM, got "${appStart}"`)
    app = { startMonth: month }
  }

  const workbook = read(file)
  const analysis = analyze(workbook, { map, ...(app ? { app } : {}) })
  out(formatReport(analysis, report))
  const analysisFails = analysis.problems.length > 0 || analysis.errors.length > 0

  if (!app || !('accounts' in app) || !householdId) {
    if (write) return fail('No household state to plan the write with.', 1)
    out('')
    out('Write plan: not built (needs --backup or --household).')
    return analysisFails ? 1 : 0
  }
  // A dry run plans as if --create-accounts were given, so it shows what would be created.
  const createAccounts = flags.has('--create-accounts')
  const built = buildPayload({
    records: analysis.records,
    app,
    householdId,
    batch: batchIdentity(workbook, mapBytes ?? ''),
    map,
    createAccounts: createAccounts || !write,
  })
  if (analysisFails) built.problems.unshift('the dry run reports problems or validation errors')
  if (!write && !createAccounts && built.payload.new_accounts.length) {
    built.problems.push(`--write needs --create-accounts: the household lacks the ${built.payload.new_accounts.length} account(s) listed above`)
  }
  const sim = simulate(built.payload, app)
  out('')
  out(formatPlan(built, sim, app, report))
  if (!write) return analysisFails || built.problems.length || sim.checks.some((c) => !c.ok) ? 1 : 0
  out('')
  return runWrite({ db: live!, confirm, out }, built, sim, report)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)))

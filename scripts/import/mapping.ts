// Turns the raw rows of each month into records shaped like the app's model (T20, ADR-060).
// Everything personal (which label is a client, which label is which card) comes from the local
// map file (data/import-map.json, gitignored); this file only holds the generic rules. A row the
// map does not cover is kept with `pending`, and the write step (T21) refuses to run while any is left.
import { addMonths, compareMonths, isMonth, type Month } from '../../src/domain/month.ts'
import { expandedTerms, signedTerms, UnsupportedFormula } from './formula.ts'
import { normalize, type RawBlock, type RawMonth, type RawRow } from './layout.ts'

export const FIRST_MONTH: Month = '2024-01-01'
/** History stops at Nov/2026 at the latest: Dec/2026 on lives in the app (ADR-023). */
export const LAST_MONTH: Month = '2026-11-01'
/** The first month-end balance: Jan/2024's "Mês Anterior" is the end of Dec/2023. */
export const FIRST_BALANCE_MONTH: Month = '2023-12-01'

export type RecordType =
  | 'business_revenue'
  | 'business_cost'
  | 'personal_income'
  | 'fixed'
  | 'other_outflow'
  /** A row of the RETIRADA block: à vista spending from checking, written like an "outras" row (ADR-060). */
  | 'cash_spending'
  | 'card_statement'
  /** Month-end balance of the emergency-fund box, as the sheet shows it (observed, not a movement). */
  | 'savings_balance'
  | 'unclassified'

export type PendingReason = 'income-label' | 'card-label' | 'income-outside-formula'

export const PENDING: Record<PendingReason, string> = {
  'income-label': 'income label not in the map (business_revenue or personal_income?)',
  'card-label': '"variáveis" label not in the map (which card, or other_outflow?)',
  'income-outside-formula': 'income row outside the SALDO FINAL formula',
}

export type ImportRecord = {
  month: Month
  type: RecordType
  /** Item name from the sheet (never printed unless asked). */
  name: string
  /** Positive cents; a balance (savings_balance) may be any integer. */
  amountCents: number
  /** All history is done (paid or received, ADR-060), whatever the sheet's checkbox says. */
  paid: true
  isOwnerSalary?: boolean
  /** Card statements: the statement's due month = the sheet month (ADR-008, ADR-022). */
  invoiceMonth?: Month
  /** Card statements: the card's name in the app, from the map. */
  card?: string
  /** Card statements: which rule of the map chose the card ("<label>#<rule number>"). */
  cardBranch?: string
  pending?: PendingReason
  source: string
}

export type Skipped = { month: Month; source: string; reason: string }

/**
 * A card for every month, or a list of rules tried in order (a label that changed hands): a rule
 * applies when the month is inside `from`–`until` and, with `withLabel`, when the same month's
 * "variáveis" block also has one of those labels.
 */
export type CardRuleEntry = { card: string; from?: Month; until?: Month; withLabel?: string[] }
export type CardRule = string | CardRuleEntry[]

/** data/import-map.json. Keys are sheet labels, matched without case, accents or extra spaces; "" = no label. */
export type ImportMap = {
  income?: Record<string, 'business_revenue' | 'personal_income'>
  cards?: Record<string, CardRule>
  /** "variáveis" labels that are not cards. */
  variableOther?: Record<string, 'other_outflow'>
  /** Closing and due days of the cards the write step creates (--create-accounts), by card name. */
  cardDays?: Record<string, { closingDay: number; dueDay: number }>
}

export type MonthResult = { records: ImportRecord[]; skipped: Skipped[] }

/** A month-end balance that could not be read: no "Mês Anterior" in the next month, or an empty cell. */
export type BalanceGap = { month: Month; reason: 'missing' | 'empty' }

const OWNER_SALARY = 'PRO LABORE'
const NO_NAME = 'Sem descrição'

/** The map with its keys normalized, so lookups ignore case, accents and spacing. */
type Lookup = { income: Map<string, string>; cards: Map<string, CardRule>; variableOther: Map<string, string> }

function lookup(map: ImportMap): Lookup {
  const keyed = <T>(record: Record<string, T> | undefined) => new Map(Object.entries(record ?? {}).map(([k, v]) => [normalize(k), v]))
  return { income: keyed(map.income), cards: keyed(map.cards), variableOther: keyed(map.variableOther) }
}

/** The card a rule gives for a month, and the number of the rule that matched (1 for a plain name). */
export function cardFor(
  rule: CardRule | undefined,
  month: Month,
  monthLabels: ReadonlySet<string> = new Set(),
): { card: string; branch: number } | null {
  if (rule === undefined) return null
  if (typeof rule === 'string') return { card: rule, branch: 1 }
  const index = rule.findIndex(
    (r) =>
      (!r.from || compareMonths(month, r.from) >= 0) &&
      (!r.until || compareMonths(month, r.until) <= 0) &&
      (!r.withLabel || r.withLabel.some((label) => monthLabels.has(normalize(label)))),
  )
  return index < 0 ? null : { card: rule[index]!.card, branch: index + 1 }
}

/** Whether a month-end balance belongs to the import: dec/2023 up to nov/2026, before the app's first month. */
export function importableBalance(month: Month, appStart: Month | null): boolean {
  if (compareMonths(month, FIRST_BALANCE_MONTH) < 0 || compareMonths(month, LAST_MONTH) > 0) return false
  return appStart === null || compareMonths(month, appStart) < 0
}

/** Months the importer may write: jan/2024 up to nov/2026, and only before the app's first month with data. */
export function importable(month: Month, appStart: Month | null): boolean {
  if (compareMonths(month, FIRST_MONTH) < 0 || compareMonths(month, LAST_MONTH) > 0) return false
  return appStart === null || compareMonths(month, appStart) < 0
}

/** The plain cell a formula points at ("B156", "$B$156"), or null. */
function plainRef(formula: string | null): string | null {
  const match = formula ? /^=?\$?([A-Z]+)\$?(\d+)$/.exec(formula.trim()) : null
  return match ? `${match[1]}${match[2]}` : null
}

type Context = { month: Month; map: Lookup; records: ImportRecord[]; skipped: Skipped[] }

function skip(ctx: Context, row: RawRow, reason: string): null {
  ctx.skipped.push({ month: ctx.month, source: row.source, reason })
  return null
}

/** Common row checks; returns the positive amount or null when the row is skipped. */
function amountOf(ctx: Context, row: RawRow): number | null {
  if (row.cents === null) return skip(ctx, row, row.text ? 'text where an amount was expected' : 'no amount')
  if (row.cents === 0) return skip(ctx, row, 'zero amount')
  if (row.cents < 0) return skip(ctx, row, 'negative amount')
  return row.cents
}

function push(ctx: Context, row: RawRow, record: Omit<ImportRecord, 'month' | 'source' | 'name' | 'paid'>): void {
  ctx.records.push({ month: ctx.month, name: row.label ?? NO_NAME, paid: true, source: row.source, ...record })
}

function mapIncome(ctx: Context, block: RawBlock): void {
  const refs = new Set(block.rows.map((r) => r.ref))
  // A row whose formula only adds and subtracts other rows of the block is a subtotal.
  const subtotals = new Map<string, string>()
  for (const row of block.rows) {
    if (!row.formula) continue
    try {
      const terms = signedTerms(row.formula)
      if (terms.size > 0 && [...terms.keys()].every((ref) => refs.has(ref))) subtotals.set(row.ref, row.formula)
    } catch (error) {
      if (!(error instanceof UnsupportedFormula)) throw error
    }
  }

  let terms: Map<string, number> | null = null
  if (block.total?.formula) {
    try {
      terms = expandedTerms(block.total.formula, (ref) => subtotals.get(ref) ?? null)
    } catch (error) {
      if (!(error instanceof UnsupportedFormula)) throw error
    }
  }

  for (const row of block.rows) {
    if (subtotals.has(row.ref)) {
      skip(ctx, row, 'subtotal computed from other income rows')
      continue
    }
    const amount = amountOf(ctx, row)
    if (amount === null) continue
    const coefficient = terms?.get(row.ref) ?? 0
    const ownerSalary = row.label !== null && normalize(row.label) === OWNER_SALARY
    if (coefficient > 0) {
      // Added in SALDO FINAL: the map says whether it is the company's revenue or personal income.
      const kind = ctx.map.income.get(normalize(row.label ?? ''))
      if (kind === 'business_revenue' || kind === 'personal_income') push(ctx, row, { type: kind, amountCents: amount })
      else push(ctx, row, { type: 'unclassified', amountCents: amount, pending: 'income-label' })
    } else if (coefficient < 0 || ownerSalary) {
      // The owner's salary is a business cost (ADR-031) even where the sheet adds it back.
      push(ctx, row, { type: 'business_cost', amountCents: amount, ...(ownerSalary ? { isOwnerSalary: true } : {}) })
    } else {
      push(ctx, row, { type: 'unclassified', amountCents: amount, pending: 'income-outside-formula' })
    }
  }
}

function mapFixed(ctx: Context, block: RawBlock, totals: Map<string, RawBlock>, bills: RawBlock | undefined): void {
  const billsTotal = bills?.total?.cents ?? null
  for (const row of block.rows) {
    const target = plainRef(row.formula)
    // A row that points at another block's total, or carries the business-bills total of the same
    // month, repeats that block: it is imported from the block itself, never as a personal bill.
    const copied =
      (target ? totals.get(target) : undefined) ??
      (bills && billsTotal !== null && billsTotal !== 0 && row.cents === billsTotal ? bills : undefined)
    if (copied) {
      skip(ctx, row, `copy of the ${copied.header} total (imported from that block)`)
      continue
    }
    const amount = amountOf(ctx, row)
    if (amount === null) continue
    // Before the income block held the company's costs (2024), its tax row sat among the fixed bills.
    const taxes = ctx.month.startsWith('2024-') && row.label !== null && normalize(row.label) === 'IMPOSTOS'
    push(ctx, row, { type: taxes ? 'business_cost' : 'fixed', amountCents: amount })
  }
}

function mapVariable(ctx: Context, block: RawBlock): void {
  const labels = new Set(block.rows.flatMap((row) => (row.label ? [normalize(row.label)] : [])))
  for (const row of block.rows) {
    const amount = amountOf(ctx, row)
    if (amount === null) continue
    const key = normalize(row.label ?? '')
    if (ctx.map.variableOther.get(key) === 'other_outflow') {
      push(ctx, row, { type: 'other_outflow', amountCents: amount })
      continue
    }
    const match = cardFor(ctx.map.cards.get(key), ctx.month, labels)
    if (match === null) push(ctx, row, { type: 'unclassified', amountCents: amount, pending: 'card-label' })
    else {
      push(ctx, row, { type: 'card_statement', amountCents: amount, invoiceMonth: ctx.month, card: match.card, cardBranch: `${key}#${match.branch}` })
    }
  }
}

function mapRows(ctx: Context, block: RawBlock, type: RecordType): void {
  for (const row of block.rows) {
    const amount = amountOf(ctx, row)
    if (amount !== null) push(ctx, row, { type, amountCents: amount })
  }
}

const PREVIOUS_BALANCE = 'MES ANTERIOR'

/**
 * POUPANÇA rows are not imported as rows: the month-end balances come from "Mês Anterior" of the
 * next month (`savingsBalances`). Its "Retirada" row sums the RETIRADA block, which is imported.
 */
function mapSavings(ctx: Context, block: RawBlock): void {
  for (const row of block.rows) {
    const key = row.label === null ? '' : normalize(row.label)
    if (key === PREVIOUS_BALANCE) continue
    if (!row.cents) continue
    if (key === 'RETIRADA') skip(ctx, row, 'POUPANÇA "Retirada" row: the sum of the RETIRADA block, imported from that block')
    else skip(ctx, row, 'POUPANÇA row other than "Mês Anterior" (ignored)')
  }
}

/**
 * The emergency fund's month-end balances: the end of month M is the "Mês Anterior" typed (or its
 * cached formula value) in month M+1, read even when M+1 itself is not imported (Dec/2026 gives
 * Nov/2026; Jan/2024 gives Dec/2023). An empty cell is reported and not imported; a zero is a real
 * balance (the box was emptied) and is imported as R$ 0,00, and listed.
 */
export function savingsBalances(
  months: RawMonth[],
  appStart: Month | null,
): { records: ImportRecord[]; gaps: BalanceGap[]; zeros: Month[] } {
  const byMonth = new Map(months.map((raw) => [raw.month, raw]))
  const records: ImportRecord[] = []
  const gaps: BalanceGap[] = []
  const zeros: Month[] = []
  for (let month = FIRST_BALANCE_MONTH; importableBalance(month, appStart); month = addMonths(month, 1)) {
    const next = byMonth.get(addMonths(month, 1))
    const row = next?.blocks
      .filter((block) => block.kind === 'savings')
      .flatMap((block) => block.rows)
      .find((r) => r.label !== null && normalize(r.label) === PREVIOUS_BALANCE)
    if (!row) gaps.push({ month, reason: 'missing' })
    else if (row.cents === null) gaps.push({ month, reason: 'empty' })
    else {
      if (row.cents === 0) zeros.push(month)
      records.push({ month, type: 'savings_balance', name: 'Saldo no fim do mês', amountCents: row.cents, paid: true, source: row.source })
    }
  }
  return { records, gaps, zeros }
}

function mapMonth(raw: RawMonth, map: Lookup): MonthResult {
  const ctx: Context = { month: raw.month, map, records: [], skipped: [] }
  const totals = new Map<string, RawBlock>()
  for (const block of raw.blocks) if (block.total) totals.set(block.total.ref, block)
  const bills = raw.blocks.find((block) => block.kind === 'businessBills')

  for (const block of raw.blocks) {
    if (block.kind === 'income') mapIncome(ctx, block)
    else if (block.kind === 'fixed') mapFixed(ctx, block, totals, bills)
    else if (block.kind === 'variable') mapVariable(ctx, block)
    else if (block.kind === 'other') mapRows(ctx, block, 'other_outflow')
    else if (block.kind === 'withdrawal') mapRows(ctx, block, 'cash_spending')
    else if (block.kind === 'businessBills') mapRows(ctx, block, 'business_cost')
    else mapSavings(ctx, block)
  }
  return ctx
}

/** Maps the importable months; the others are left out whole. */
export function mapMonths(
  months: RawMonth[],
  map: ImportMap = {},
  appStart: Month | null = null,
): MonthResult & { outOfPeriod: Month[]; alreadyInApp: Month[]; balanceGaps: BalanceGap[]; zeroBalances: Month[] } {
  const keys = lookup(map)
  const records: ImportRecord[] = []
  const skipped: Skipped[] = []
  const outOfPeriod: Month[] = []
  const alreadyInApp: Month[] = []
  for (const raw of months) {
    if (!importable(raw.month, null)) {
      outOfPeriod.push(raw.month)
      continue
    }
    if (!importable(raw.month, appStart)) {
      alreadyInApp.push(raw.month)
      continue
    }
    const result = mapMonth(raw, keys)
    records.push(...result.records)
    skipped.push(...result.skipped)
  }
  const balances = savingsBalances(months, appStart)
  records.push(...balances.records)
  return { records, skipped, outOfPeriod, alreadyInApp, balanceGaps: balances.gaps, zeroBalances: balances.zeros }
}

/** Checks every record against the app's rules; returns one message per problem (by source, never by name). */
export function validateRecords(records: ImportRecord[]): string[] {
  const errors: string[] = []
  const statements = new Set<string>()
  for (const r of records) {
    const where = `${r.source} (${r.type})`
    if (!isMonth(r.month)) errors.push(`${where}: month is not the 1st of a month`)
    else if (r.type === 'savings_balance' ? !importableBalance(r.month, null) : !importable(r.month, null)) {
      errors.push(`${where}: month outside ${r.type === 'savings_balance' ? 'dec/2023' : 'jan/2024'}–nov/2026`)
    }
    if (!Number.isSafeInteger(r.amountCents)) errors.push(`${where}: amount is not integer cents`)
    if (r.type !== 'savings_balance' && !(r.amountCents > 0)) errors.push(`${where}: amount must be positive`)
    if (r.name.trim() === '') errors.push(`${where}: empty name`)
    if (r.type === 'card_statement') {
      // A statement is named by its due month (the sheet month), one pre-loaded amount per card and month (ADR-024).
      if (!r.invoiceMonth || !isMonth(r.invoiceMonth)) errors.push(`${where}: statement without a due month`)
      else if (r.invoiceMonth !== r.month) errors.push(`${where}: statement due month differs from the sheet month`)
      if (!r.card) errors.push(`${where}: statement without a card`)
      const key = `${r.card}|${r.invoiceMonth}`
      if (statements.has(key)) errors.push(`${where}: second statement for the same card in one month`)
      statements.add(key)
    }
  }
  return errors
}

/**
 * Card statements of one card and month added together. The sheet sometimes lists one card twice in
 * a month (two labels that map to the same card); the app holds one pre-loaded amount per card and
 * statement (ADR-024), so they become one record that keeps every source.
 */
export function mergeStatements(records: ImportRecord[]): { records: ImportRecord[]; collisions: { month: Month; card: string }[] } {
  const out: ImportRecord[] = []
  const collisions: { month: Month; card: string }[] = []
  const byKey = new Map<string, ImportRecord>()
  for (const r of records) {
    if (r.type !== 'card_statement') {
      out.push(r)
      continue
    }
    const key = `${r.card}|${r.invoiceMonth}`
    const existing = byKey.get(key)
    if (existing) {
      existing.amountCents += r.amountCents
      existing.source = `${existing.source}+${r.source}`
      existing.cardBranch = [...new Set([...(existing.cardBranch ?? '').split('+'), r.cardBranch ?? ''])].filter(Boolean).join('+')
      collisions.push({ month: r.month, card: r.card ?? '' })
    } else {
      const copy = { ...r }
      byKey.set(key, copy)
      out.push(copy)
    }
  }
  return { records: out, collisions }
}

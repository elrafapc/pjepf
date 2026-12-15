// Finds the months and blocks of a year sheet by their labels, whatever the layout (2024 starts
// one column to the left of 2025/2026, and blocks move rows from month to month). Only structural
// labels live here; item names come from the file and stay out of the repository.
import { roundHalfUp } from '../../src/domain/money.ts'
import { type Month } from '../../src/domain/month.ts'
import { cellRef, columnNumber, offsetColumn, splitRef, type Cell, type Sheet } from './xlsx.ts'

export type BlockKind = 'income' | 'fixed' | 'variable' | 'other' | 'withdrawal' | 'businessBills' | 'savings'

export type RawRow = {
  /** Sheet-qualified reference of the value cell, e.g. "2026!F5". */
  source: string
  /** Reference of the value cell inside the sheet, e.g. "F5". */
  ref: string
  label: string | null
  cents: number | null
  /** Text found where an amount was expected. */
  text: string | null
  /** Checkbox next to the amount: true ticked, false unticked, null none. */
  paid: boolean | null
  /** Formula of the value cell ('' for a shared-formula child), null when typed. */
  formula: string | null
}

export type RawBlock = {
  kind: BlockKind
  header: string
  rows: RawRow[]
  /** The block's own total (TOTAL, SALDO FINAL or Total row), when it has one. */
  total: { ref: string; cents: number | null; formula: string | null } | null
}

export type RawMonth = { sheet: string; month: Month; blocks: RawBlock[] }

const MONTH_NAMES = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO']

/** Block headers, written in capitals in the sheet. POUPANÇA only counts in column A (the plan has a "Poupança" row). */
const HEADERS: Record<string, BlockKind> = {
  ENTRADAS: 'income',
  FIXAS: 'fixed',
  VARIÁVEIS: 'variable',
  OUTRAS: 'other',
  RETIRADA: 'withdrawal',
  'RIPC BILLS': 'businessBills',
  POUPANÇA: 'savings',
}

export function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[-_.]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase()
}

function text(cell: Cell | undefined): string | null {
  if (!cell || typeof cell.value !== 'string') return null
  const value = cell.value.trim()
  return value === '' ? null : value
}

function toCents(value: number): number {
  return roundHalfUp(value * 100)
}

function readTotal(sheet: Sheet, ref: string): RawBlock['total'] {
  const cell = sheet.cells.get(ref)
  return {
    ref,
    cents: typeof cell?.value === 'number' ? toCents(cell.value) : null,
    formula: cell?.formula ?? null,
  }
}

function isEnd(kind: BlockKind, label: string | null, valueText: string | null): boolean {
  const key = label ? normalize(label) : ''
  if (kind === 'income') return key === 'SALDO FINAL' || key === 'TOTAL'
  if (kind === 'savings') return normalize(valueText ?? '') === 'VALOR'
  return key === 'TOTAL'
}

function readBlock(sheet: Sheet, kind: BlockKind, header: string, headerRef: string, lastRow: number): RawBlock {
  const { column, row: headerRow } = splitRef(headerRef)
  const valueColumn = offsetColumn(column, 1)
  const flagColumn = offsetColumn(column, 2)
  const rows: RawRow[] = []
  let total: RawBlock['total'] = null

  for (let row = headerRow + 1; row <= lastRow; row++) {
    const labelCell = sheet.cells.get(cellRef(column, row))
    const valueCell = sheet.cells.get(cellRef(valueColumn, row))
    const label = text(labelCell)
    const valueText = text(valueCell)
    if (label && HEADERS[label] !== undefined) break // another block starts (headers are matched exactly, in capitals)
    if (isEnd(kind, label, valueText)) {
      if (kind !== 'savings') total = readTotal(sheet, cellRef(valueColumn, row))
      break
    }
    if (!labelCell && !valueCell) {
      if (kind === 'savings') break
      continue
    }
    const flag = sheet.cells.get(cellRef(flagColumn, row))?.value
    const ref = cellRef(valueColumn, row)
    rows.push({
      source: `${sheet.name}!${ref}`,
      ref,
      label,
      cents: typeof valueCell?.value === 'number' ? toCents(valueCell.value) : null,
      text: valueText,
      paid: typeof flag === 'boolean' ? flag : null,
      formula: valueCell?.formula ?? null,
    })
  }
  return { kind, header, rows, total }
}

export type SheetLayout = { months: RawMonth[]; problems: string[] }

/** Months of one year sheet, in order, each with the blocks found inside it. */
export function readYearSheet(sheet: Sheet, year: number): SheetLayout {
  const problems: string[] = []
  const starts: { row: number; index: number }[] = []
  for (let row = 1; row <= sheet.maxRow; row++) {
    const label = text(sheet.cells.get(cellRef('A', row)))
    const index = label ? MONTH_NAMES.findIndex((name) => normalize(name) === normalize(label)) : -1
    if (index >= 0) starts.push({ row, index })
  }
  if (starts.length !== 12 || starts.some((start, i) => start.index !== i)) {
    problems.push(`${sheet.name}: expected the 12 months in order, found ${starts.length}`)
  }

  const months: RawMonth[] = starts.map((start, i) => {
    const lastRow = (starts[i + 1]?.row ?? sheet.maxRow + 1) - 1
    const month = `${year}-${String(start.index + 1).padStart(2, '0')}-01`
    const headers: { ref: string; label: string; kind: BlockKind }[] = []
    for (const [ref, cell] of sheet.cells) {
      const { column, row } = splitRef(ref)
      if (row <= start.row || row > lastRow) continue
      const label = text(cell)
      const kind = label ? HEADERS[label] : undefined
      if (!label || !kind) continue
      if (kind === 'savings' && column !== 'A') continue
      headers.push({ ref, label, kind })
    }
    headers.sort((a, b) => splitRef(a.ref).row - splitRef(b.ref).row || columnNumber(splitRef(a.ref).column) - columnNumber(splitRef(b.ref).column))
    const blocks = headers.map((h) => readBlock(sheet, h.kind, h.label, h.ref, lastRow))
    for (const kind of ['income', 'fixed', 'variable'] as const) {
      if (!blocks.some((b) => b.kind === kind)) problems.push(`${sheet.name} ${month}: no ${kind} block`)
    }
    return { sheet: sheet.name, month, blocks }
  })
  return { months, problems }
}

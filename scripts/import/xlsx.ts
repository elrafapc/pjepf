// Minimal .xlsx reader for the local history import (T20). No dependency: unzips with node:zlib and
// reads the few XML parts it needs with regular expressions. It keeps, per cell, the value Excel or
// Google Sheets cached when the file was saved and the formula text, so the importer can tell typed
// values from formulas. Not supported: ZIP64, encrypted files, .xls.
import { inflateRawSync } from 'node:zlib'

export type CellValue = number | string | boolean | null

export type Cell = {
  /** Cached value; null for an empty cell or a cell holding an error. */
  value: CellValue
  /** Formula text without "=", '' for a shared-formula child (its text lives in another cell), null for a typed value. */
  formula: string | null
  /** Error code (#REF!, #N/A…) when the cell holds one. */
  error?: string
}

export type Sheet = { name: string; cells: Map<string, Cell>; merges: string[]; maxRow: number }

export type Workbook = { sheets: Sheet[] }

// ── Cell references ─────────────────────────────────────────────────────────────

export function columnNumber(column: string): number {
  let n = 0
  for (const ch of column) n = n * 26 + ch.charCodeAt(0) - 64
  return n
}

export function columnName(n: number): string {
  let name = ''
  while (n > 0) {
    const rest = (n - 1) % 26
    name = String.fromCharCode(65 + rest) + name
    n = Math.floor((n - 1) / 26)
  }
  return name
}

export function splitRef(ref: string): { column: string; row: number } {
  const match = /^\$?([A-Z]+)\$?(\d+)$/.exec(ref)
  if (!match) throw new Error(`Invalid cell reference: ${ref}`)
  return { column: match[1]!, row: Number(match[2]) }
}

export function cellRef(column: string, row: number): string {
  return `${column}${row}`
}

/** Column n steps to the right: offsetColumn('E', 1) = 'F'. */
export function offsetColumn(column: string, steps: number): string {
  return columnName(columnNumber(column) + steps)
}

// ── ZIP ─────────────────────────────────────────────────────────────────────────

function readZip(buffer: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>()
  let eocd = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Not an .xlsx file (no ZIP directory found)')
  const count = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  if (offset === 0xffffffff) throw new Error('ZIP64 files are not supported')

  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('Corrupt ZIP directory')
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength)
    offset += 46 + nameLength + extraLength + commentLength

    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`Corrupt ZIP entry: ${name}`)
    const dataStart = localOffset + 30 + buffer.readUInt16LE(localOffset + 26) + buffer.readUInt16LE(localOffset + 28)
    const data = buffer.subarray(dataStart, dataStart + compressedSize)
    if (method === 0) files.set(name, data)
    else if (method === 8) files.set(name, inflateRawSync(data))
    else throw new Error(`Unsupported ZIP compression ${method} in ${name}`)
  }
  return files
}

// ── XML helpers ─────────────────────────────────────────────────────────────────

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, entity: string) => {
    if (entity === 'amp') return '&'
    if (entity === 'lt') return '<'
    if (entity === 'gt') return '>'
    if (entity === 'quot') return '"'
    if (entity === 'apos') return "'"
    return String.fromCodePoint(entity[1] === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)))
  })
}

function attributes(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const match of text.matchAll(/([\w:]+)="([^"]*)"/g)) out[match[1]!] = decode(match[2]!)
  return out
}

/** Text of <t> runs, leaving out phonetic runs (<rPh>). */
function richText(xml: string): string {
  const plain = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
  let text = ''
  for (const match of plain.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) text += decode(match[1] ?? '')
  return text
}

function part(files: Map<string, Buffer>, name: string): string {
  const data = files.get(name)
  if (!data) throw new Error(`Missing part in .xlsx: ${name}`)
  return data.toString('utf8')
}

// ── Workbook ────────────────────────────────────────────────────────────────────

function parseSheet(name: string, xml: string, strings: string[]): Sheet {
  const cells = new Map<string, Cell>()
  let maxRow = 0
  for (const match of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = attributes(match[1]!)
    const body = match[2] ?? ''
    const ref = attrs.r
    if (!ref) continue
    const formulaMatch = /<f\b[^>]*?(?:\/>|>([\s\S]*?)<\/f>)/.exec(body)
    const formula = formulaMatch ? decode(formulaMatch[1] ?? '') : null
    const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]
    const v = raw === undefined ? undefined : decode(raw)
    const type = attrs.t ?? 'n'

    let value: CellValue = null
    let error: string | undefined
    if (type === 's') value = v === undefined ? null : (strings[Number(v)] ?? null)
    else if (type === 'inlineStr') value = richText(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '')
    else if (type === 'str' || type === 'd') value = v ?? null
    else if (type === 'b') value = v === undefined ? null : v === '1'
    else if (type === 'e') error = v ?? '#ERROR'
    else if (v !== undefined && v !== '') value = Number(v)

    if (value === null && formula === null && error === undefined) continue
    cells.set(ref, error === undefined ? { value, formula } : { value, formula, error })
    maxRow = Math.max(maxRow, splitRef(ref).row)
  }
  const merges = [...xml.matchAll(/<mergeCell\b([^>]*?)\/?>/g)].map((m) => attributes(m[1]!).ref ?? '').filter(Boolean)
  return { name, cells, merges, maxRow }
}

export function readWorkbook(buffer: Buffer): Workbook {
  const files = readZip(buffer)
  const strings = files.has('xl/sharedStrings.xml')
    ? [...part(files, 'xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => richText(m[1]!))
    : []
  const targets = new Map<string, string>()
  for (const match of part(files, 'xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const attrs = attributes(match[1]!)
    if (!attrs.Id || !attrs.Target) continue
    const target = attrs.Target.replace(/^\//, '')
    targets.set(attrs.Id, target.startsWith('xl/') ? target : `xl/${target}`)
  }
  const sheets: Sheet[] = []
  for (const match of part(files, 'xl/workbook.xml').matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const attrs = attributes(match[1]!)
    const target = targets.get(attrs['r:id'] ?? '')
    if (!attrs.name || !target) continue
    sheets.push(parseSheet(attrs.name, part(files, target), strings))
  }
  return { sheets }
}

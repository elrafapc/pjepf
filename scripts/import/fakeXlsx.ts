// Test helper: writes a minimal .xlsx in memory (shared strings, numbers, booleans, formulas with a
// cached value, merged cells), so the importer's tests run on made-up data only. No dependency.
import { crc32, deflateRawSync } from 'node:zlib'
import { columnNumber, splitRef } from './xlsx.ts'

export type FakeCell = number | string | boolean | { f: string; v?: number | string | boolean }
export type FakeSheet = { name: string; cells: Record<string, FakeCell>; merges?: string[] }

function escape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function sheetXml(sheet: FakeSheet, strings: string[]): string {
  const index = (text: string) => {
    const at = strings.indexOf(text)
    if (at >= 0) return at
    strings.push(text)
    return strings.length - 1
  }
  const rows = new Map<number, string[]>()
  const refs = Object.keys(sheet.cells).sort((a, b) => splitRef(a).row - splitRef(b).row || columnNumber(splitRef(a).column) - columnNumber(splitRef(b).column))
  for (const ref of refs) {
    const cell = sheet.cells[ref]!
    let xml: string
    if (typeof cell === 'number') xml = `<c r="${ref}"><v>${cell}</v></c>`
    else if (typeof cell === 'boolean') xml = `<c r="${ref}" t="b"><v>${cell ? 1 : 0}</v></c>`
    else if (typeof cell === 'string') xml = `<c r="${ref}" t="s"><v>${index(cell)}</v></c>`
    else {
      const f = `<f>${escape(cell.f)}</f>`
      if (cell.v === undefined) xml = `<c r="${ref}">${f}</c>`
      else if (typeof cell.v === 'string') xml = `<c r="${ref}" t="str">${f}<v>${escape(cell.v)}</v></c>`
      else if (typeof cell.v === 'boolean') xml = `<c r="${ref}" t="b">${f}<v>${cell.v ? 1 : 0}</v></c>`
      else xml = `<c r="${ref}">${f}<v>${cell.v}</v></c>`
    }
    const row = splitRef(ref).row
    rows.set(row, [...(rows.get(row) ?? []), xml])
  }
  const data = [...rows].map(([row, cells]) => `<row r="${row}">${cells.join('')}</row>`).join('')
  const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${data}</sheetData>${merges}</worksheet>`
}

function zip(files: [string, string][]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const [name, content] of files) {
    const raw = Buffer.from(content, 'utf8')
    const data = deflateRawSync(raw)
    const nameBytes = Buffer.from(name, 'utf8')
    const crc = crc32(raw)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(8, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, nameBytes, data)
    centrals.push(central, nameBytes)
    offset += local.length + nameBytes.length + data.length
  }
  const directory = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}

export function buildXlsx(sheets: FakeSheet[]): Buffer {
  const strings: string[] = []
  const sheetFiles = sheets.map((sheet, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sheet, strings)])
  const sharedStrings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((s) => `<si><t xml:space="preserve">${escape(s)}</t></si>`).join('')}</sst>`
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${escape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`
  return zip([
    ['[Content_Types].xml', types],
    ['xl/workbook.xml', workbook],
    ['xl/_rels/workbook.xml.rels', rels],
    ['xl/sharedStrings.xml', sharedStrings],
    ...sheetFiles,
  ])
}

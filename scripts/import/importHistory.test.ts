// T20 dry-run importer (ADR-060). Fake data only: every workbook here is built in memory by buildXlsx,
// and every label and card name below is made up.
import { analyze, formatReport, main, type AnalyzeOptions } from '../import-history.ts'
import { accountNeeds, appStateFromBackup, balancesOf, type AppAccount, type AppState } from './appState.ts'
import { buildXlsx, type FakeCell, type FakeSheet } from './fakeXlsx.ts'
import { expandedTerms, signedTerms, UnsupportedFormula } from './formula.ts'
import { cardFor, mergeStatements, validateRecords, type ImportMap, type ImportRecord } from './mapping.ts'
import { offsetColumn, readWorkbook } from './xlsx.ts'

const MONTHS = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO']
const ROWS_PER_MONTH = 14

type Cells = Record<string, FakeCell>
type Edit = (month: number, cells: Cells, row: number, cols: { fixed: string; variable: string }) => void

/**
 * One fake year sheet, 12 month blocks of 14 rows. "shifted" is the 2024 layout (blocks one column
 * to the left, income without costs plus an unlabeled row, a "Total" row); "current" is 2025/2026.
 * Each month: revenue 10.000,00, owner's salary 1.000,00 and DAS 600,00 (current), or an unlabeled
 * 200,00 (shifted); fixed 2.000,00 + 100,00 + a zero row; one card statement 500,555; one other
 * outflow 50,00; one RETIRADA row 80,00; savings rows: "Mês Anterior" (the previous month's end
 * balance), a "Retirada" row that sums the RETIRADA block, and "Saldo Atual".
 */
function fakeYear(year: number, layout: 'shifted' | 'current', opening: number, edit?: Edit): FakeSheet {
  const cells: Cells = {}
  const merges: string[] = []
  const fixed = layout === 'shifted' ? 'D' : 'E'
  const variable = layout === 'shifted' ? 'H' : 'I'
  const fv = offsetColumn(fixed, 1)
  const vv = offsetColumn(variable, 1)
  let balance = opening
  for (let m = 0; m < 12; m++) {
    const r = 1 + m * ROWS_PER_MONTH
    cells[`A${r}`] = MONTHS[m]!
    merges.push(`A${r}:R${r}`)
    cells[`A${r + 1}`] = 'ENTRADAS'
    cells[`B${r + 1}`] = 'VALOR'
    cells[`A${r + 2}`] = 'Cliente Fictício'
    cells[`B${r + 2}`] = 10000
    cells[`C${r + 2}`] = true
    if (layout === 'current') {
      cells[`A${r + 3}`] = 'PRO LABORE'
      cells[`B${r + 3}`] = 1000
      cells[`C${r + 3}`] = true
      cells[`A${r + 4}`] = 'DAS'
      cells[`B${r + 4}`] = 600
      cells[`C${r + 4}`] = false
      cells[`A${r + 5}`] = 'SALDO FINAL'
      cells[`B${r + 5}`] = { f: `B${r + 2}-SUM(B${r + 3}:B${r + 4})`, v: 8400 }
      cells[`M${r + 4}`] = 'Poupança' // the plan's row, never a savings block
    } else {
      cells[`B${r + 3}`] = 200 // an income row with no label
      cells[`A${r + 5}`] = 'Total'
      cells[`B${r + 5}`] = { f: `SUM(B${r + 2}:B${r + 4})`, v: 10200 }
    }

    cells[`${fixed}${r + 2}`] = 'FIXAS'
    cells[`${fv}${r + 2}`] = 'VALOR'
    cells[`${fixed}${r + 3}`] = 'Aluguel Fictício'
    cells[`${fv}${r + 3}`] = 2000
    cells[`${offsetColumn(fixed, 2)}${r + 3}`] = false // unticked: still imported as done
    cells[`${fixed}${r + 4}`] = 'Internet Fictícia'
    cells[`${fv}${r + 4}`] = 100
    cells[`${fixed}${r + 5}`] = 'Item Zerado'
    cells[`${fv}${r + 5}`] = 0
    cells[`${fixed}${r + 6}`] = 'TOTAL'
    cells[`${fv}${r + 6}`] = { f: `SUM(${fv}${r + 3}:${fv}${r + 5})`, v: 2100 }

    cells[`${variable}${r + 2}`] = 'VARIÁVEIS'
    cells[`${vv}${r + 2}`] = 'VALOR'
    cells[`${variable}${r + 3}`] = 'cartao x'
    cells[`${vv}${r + 3}`] = 500.555
    cells[`${variable}${r + 4}`] = 'TOTAL'
    cells[`${vv}${r + 4}`] = { f: `SUM(${vv}${r + 3}:${vv}${r + 3})`, v: 500.555 }
    cells[`${variable}${r + 5}`] = 'OUTRAS'
    cells[`${vv}${r + 5}`] = 'VALOR'
    cells[`${variable}${r + 6}`] = 'Doação Fictícia'
    cells[`${vv}${r + 6}`] = 50
    cells[`${variable}${r + 7}`] = 'TOTAL'
    cells[`${vv}${r + 7}`] = { f: `SUM(${vv}${r + 6}:${vv}${r + 6})`, v: 50 }
    cells[`${variable}${r + 8}`] = 'RETIRADA'
    cells[`${vv}${r + 8}`] = 'VALOR'
    cells[`${variable}${r + 9}`] = 'Conserto Fictício'
    cells[`${vv}${r + 9}`] = 80
    cells[`${variable}${r + 10}`] = 'TOTAL'
    cells[`${vv}${r + 10}`] = { f: `SUM(${vv}${r + 9}:${vv}${r + 9})`, v: 80 }

    cells[`A${r + 7}`] = 'POUPANÇA'
    cells[`B${r + 7}`] = 'VALOR'
    cells[`A${r + 8}`] = 'Mês Anterior'
    cells[`B${r + 8}`] = balance
    cells[`A${r + 9}`] = 'Poupado no Mês'
    cells[`B${r + 9}`] = 300
    cells[`A${r + 10}`] = 'Rendimento'
    cells[`B${r + 10}`] = 10
    cells[`A${r + 11}`] = 'Retirada'
    cells[`B${r + 11}`] = { f: `${vv}${r + 10}*-1`, v: -80 }
    balance += 310 - 80
    cells[`A${r + 12}`] = 'Saldo Atual'
    cells[`B${r + 12}`] = { f: `SUM(B${r + 8}:B${r + 11})`, v: balance }
    edit?.(m, cells, r, { fixed: fv, variable: vv })
  }
  return { name: String(year), cells, merges }
}

function fakeWorkbook(edits: Partial<Record<2024 | 2025 | 2026, Edit>> = {}): Buffer {
  return buildXlsx([
    fakeYear(2024, 'shifted', 1000, edits[2024]),
    fakeYear(2025, 'current', 1000 + 12 * 230, edits[2025]),
    fakeYear(2026, 'current', 1000 + 24 * 230, edits[2026]),
    { name: '2027', cells: { A1: 'JANEIRO' } }, // never read (ADR-023)
  ])
}

const MAP: ImportMap = {
  income: { 'cliente ficticio': 'business_revenue', '': 'personal_income' },
  cards: { 'Cartão X': [{ until: '2025-12-01', card: 'Cartão A' }, { from: '2026-01-01', card: 'Cartão B' }] },
}

/** Months that have plan lines (month-end balances start one month earlier, in dec/2023). */
const planMonths = (records: ImportRecord[]) => [...new Set(records.filter((r) => r.type !== 'savings_balance').map((r) => r.month))]

const run = (options: AnalyzeOptions = {}, edits?: Parameters<typeof fakeWorkbook>[0]) => analyze(fakeWorkbook(edits), { map: MAP, ...options })

describe('readWorkbook', () => {
  it('reads strings, numbers, booleans, formulas with their cached values and merges', () => {
    const book = readWorkbook(
      buildXlsx([
        {
          name: 'Plan',
          cells: { A1: 'Olá & <tchau>', B1: 12.5, C1: true, D1: { f: 'B1*2', v: 25 }, E1: { f: 'A1', v: 'texto' }, A3: 0 },
          merges: ['A1:B1'],
        },
      ]),
    )
    const sheet = book.sheets[0]!
    expect(sheet.name).toBe('Plan')
    expect(sheet.cells.get('A1')).toEqual({ value: 'Olá & <tchau>', formula: null })
    expect(sheet.cells.get('B1')?.value).toBe(12.5)
    expect(sheet.cells.get('C1')?.value).toBe(true)
    expect(sheet.cells.get('D1')).toEqual({ value: 25, formula: 'B1*2' })
    expect(sheet.cells.get('E1')).toEqual({ value: 'texto', formula: 'A1' })
    expect(sheet.cells.get('A3')?.value).toBe(0)
    expect(sheet.maxRow).toBe(3)
    expect(sheet.merges).toEqual(['A1:B1'])
  })

  it('refuses a file that is not a zip', () => {
    expect(() => readWorkbook(Buffer.from('not a spreadsheet at all, just some text'))).toThrow(/Not an .xlsx/)
  })
})

describe('formula terms', () => {
  it('reads sums, ranges and parentheses as signed cells', () => {
    expect(Object.fromEntries(signedTerms('(B3+B4)-SUM(B5:B7)'))).toEqual({ B3: 1, B4: 1, B5: -1, B6: -1, B7: -1 })
    expect(Object.fromEntries(signedTerms('=SUM($F$4:F5, F9)'))).toEqual({ F4: 1, F5: 1, F9: 1 })
  })

  it('inlines a subtotal row and lets cancelling cells drop out', () => {
    const inline = (ref: string) => (ref === 'B9' ? 'B3-SUM(B4:B8)' : null)
    expect(Object.fromEntries(expandedTerms('B4+B9', inline))).toEqual({ B3: 1, B5: -1, B6: -1, B7: -1, B8: -1 })
  })

  it('refuses products, literal numbers and other sheets instead of guessing', () => {
    expect(() => signedTerms('J24*-1')).toThrow(UnsupportedFormula)
    expect(() => signedTerms('B11*0.1')).toThrow(UnsupportedFormula)
    expect(() => signedTerms('SetUp!$B$2')).toThrow(UnsupportedFormula)
  })
})

describe('analyze (dry run)', () => {
  it('reads jan/2024–nov/2026 by label in both layouts and leaves Dec/2026 out', () => {
    const result = run()
    expect(result.problems).toEqual([])
    expect(result.errors).toEqual([])
    expect(result.outOfPeriod).toEqual(['2026-12-01'])
    expect(result.alreadyInApp).toEqual([])
    const months = planMonths(result.records)
    expect(months).toHaveLength(35)
    expect(months[0]).toBe('2024-01-01')
    expect(months.at(-1)).toBe('2026-11-01')
    // 2024: 7 lines a month; 2025 and 2026: 8; plus 36 month-end balances (dec/2023–nov/2026).
    expect(result.records).toHaveLength(12 * 7 + 12 * 8 + 11 * 8 + 36)
    expect(result.records.filter((r) => r.pending)).toEqual([])
  })

  it('imports only the months before the app’s first month with data', () => {
    const result = run({ app: { startMonth: '2025-06-01' } })
    const months = planMonths(result.records)
    expect(months.at(-1)).toBe('2025-05-01')
    expect(result.records.filter((r) => r.type === 'savings_balance').map((r) => r.month).at(-1)).toBe('2025-05-01')
    expect(result.alreadyInApp[0]).toBe('2025-06-01')
    expect(result.alreadyInApp).toHaveLength(18) // jun/2025–nov/2026
    expect(result.outOfPeriod).toEqual(['2026-12-01'])
  })

  it('splits income by the SALDO FINAL formula and the map, and flags the owner salary', () => {
    const records = run().records.filter((r) => r.month === '2025-03-01')
    expect(records.filter((r) => r.type === 'business_revenue').map((r) => r.amountCents)).toEqual([1000000])
    expect(records.filter((r) => r.type === 'business_cost').map((r) => [r.amountCents, r.isOwnerSalary ?? false])).toEqual([
      [100000, true],
      [60000, false],
    ])
  })

  it('takes an unlabeled income row as personal income when the map says so', () => {
    const records = run().records.filter((r) => r.month === '2024-05-01')
    expect(records.filter((r) => r.type === 'personal_income').map((r) => r.amountCents)).toEqual([20000])
  })

  it('leaves income and card labels outside the map pending', () => {
    const records = analyze(fakeWorkbook(), {}).records
    expect(records.filter((r) => r.pending === 'income-label')).toHaveLength(35 + 12) // + 2024's unlabeled row
    expect(records.filter((r) => r.pending === 'card-label')).toHaveLength(35)
  })

  it('rounds to cents half away from zero and picks the card by month', () => {
    const statements = run().records.filter((r) => r.type === 'card_statement')
    const december = statements.find((r) => r.month === '2025-12-01')!
    const january = statements.find((r) => r.month === '2026-01-01')!
    expect(december).toMatchObject({ amountCents: 50056, invoiceMonth: '2025-12-01', card: 'Cartão A' })
    expect(january).toMatchObject({ amountCents: 50056, invoiceMonth: '2026-01-01', card: 'Cartão B' })
  })

  it('treats all history as done, whatever the checkbox says', () => {
    expect(run().records.every((r) => r.paid === true)).toBe(true)
  })

  it('imports each RETIRADA row as à vista spending and skips the POUPANÇA row that sums them', () => {
    const result = run()
    const april = result.records.filter((r) => r.month === '2025-04-01' && r.type === 'cash_spending')
    expect(april.map((r) => [r.name, r.amountCents])).toEqual([['Conserto Fictício', 8000]])
    expect(result.records.filter((r) => r.type === 'cash_spending')).toHaveLength(35)
    const reasons = result.skipped.filter((s) => s.month === '2025-04-01').map((s) => s.reason)
    expect(reasons).toContain('POUPANÇA "Retirada" row: the sum of the RETIRADA block, imported from that block')
    expect(reasons.filter((r) => r === 'POUPANÇA row other than "Mês Anterior" (ignored)')).toHaveLength(3)
  })

  it('reads the month-end balance of M from "Mês Anterior" of M+1, dec/2023 and nov/2026 included', () => {
    const balances = run().records.filter((r) => r.type === 'savings_balance')
    expect(balances).toHaveLength(36)
    expect(balances[0]).toMatchObject({ month: '2023-12-01', amountCents: 100000, source: '2024!B9' })
    expect(balances.find((r) => r.month === '2024-02-01')?.amountCents).toBe(146000) // march's Mês Anterior
    expect(balances.at(-1)).toMatchObject({ month: '2026-11-01', amountCents: (1000 + 35 * 230) * 100 }) // from dez/2026
  })

  it('uses the cached value of a formula, reports an empty balance and imports a zero one', () => {
    const result = run(
      {},
      {
        2025: (m, cells, r) => {
          if (m === 1) cells[`B${r + 8}`] = { f: `B${r - 2}`, v: 4321 } // fev: formula → jan's end
          if (m === 4) delete cells[`B${r + 8}`] // mai: empty → abr's end
          if (m === 6) cells[`B${r + 8}`] = 0 // jul: zero → jun's end
        },
      },
    )
    const balances = result.records.filter((r) => r.type === 'savings_balance')
    expect(balances.find((r) => r.month === '2025-01-01')?.amountCents).toBe(432100)
    expect(balances.some((r) => r.month === '2025-04-01')).toBe(false)
    expect(balances.find((r) => r.month === '2025-06-01')?.amountCents).toBe(0)
    expect(balances).toHaveLength(35)
    expect(result.balanceGaps).toEqual([{ month: '2025-04-01', reason: 'empty' }])
    expect(result.zeroBalances).toEqual(['2025-06-01'])
    expect(result.errors).toEqual([])
    expect(formatReport(result)).toContain('1 at R$ 0,00 (imported as zero): jun/2025')
  })

  it('sends "outras" to other outflows and a mapped non-card label too', () => {
    const result = analyze(fakeWorkbook(), { map: { ...MAP, variableOther: { 'CARTAO X': 'other_outflow' } } })
    const april = result.records.filter((r) => r.month === '2025-04-01' && r.type === 'other_outflow')
    expect(april.map((r) => r.amountCents).sort((a, b) => a - b)).toEqual([5000, 50056])
    expect(result.records.some((r) => r.type === 'card_statement')).toBe(false)
  })

  it('makes the 2024 tax row a business cost', () => {
    const records = run({}, { 2024: (m, cells, r, cols) => m === 1 && ((cells[`D${r + 4}`] = 'Impostos'), (cells[`${cols.fixed}${r + 4}`] = 300)) }).records
    const february = records.filter((r) => r.month === '2024-02-01')
    expect(february.filter((r) => r.type === 'business_cost').map((r) => r.amountCents)).toEqual([30000])
    expect(february.filter((r) => r.type === 'fixed').map((r) => r.amountCents)).toEqual([200000])
  })

  it('matches every total of a consistent sheet', () => {
    expect(run().mismatches).toEqual([])
  })

  it('lists months whose totals disagree, with the likely cause', () => {
    const result = run(
      {},
      {
        2025: (m, cells, r, cols) => {
          if (m === 2) cells[`${cols.fixed}${r + 6}`] = 1999 // FIXAS total typed over
          if (m !== 0) return
          cells[`A${r + 5}`] = 'LUCRO EMPRESA' // jan: SALDO FINAL adds the owner's salary back
          cells[`B${r + 5}`] = { f: `B${r + 2}-SUM(B${r + 3}:B${r + 4})`, v: 8400 }
          cells[`A${r + 6}`] = 'SALDO FINAL'
          cells[`B${r + 6}`] = { f: `B${r + 3}+B${r + 5}`, v: 9400 }
        },
      },
    )
    expect(result.mismatches).toEqual([
      {
        month: '2025-01-01',
        check: 'ENTRADAS: income − costs vs SALDO FINAL/Total',
        sheetCents: 940000,
        computedCents: 840000,
        note: "the sheet's SALDO FINAL does not subtract the owner's salary",
      },
      { month: '2025-03-01', check: 'FIXAS: rows vs TOTAL', sheetCents: 199900, computedCents: 210000, note: 'the total is a typed number, not a formula' },
    ])
    expect(result.skipped.some((s) => s.month === '2025-01-01' && s.reason.startsWith('subtotal'))).toBe(true)
  })

  it('skips a fixed row carrying the business-bills total of its month, in any year, and counts them per year', () => {
    const result = run(
      {},
      {
        2025: (m, cells, r, cols) => {
          if (m !== 3) return
          cells[`O${r + 2}`] = 'RIPC BILLS'
          cells[`P${r + 2}`] = 'VALOR'
          cells[`O${r + 3}`] = 'Conta Fictícia da Empresa'
          cells[`P${r + 3}`] = 300
          cells[`O${r + 4}`] = 'TOTAL'
          cells[`P${r + 4}`] = { f: `SUM(P${r + 3}:P${r + 3})`, v: 300 }
          cells[`E${r + 5}`] = 'Contas da Empresa'
          cells[`${cols.fixed}${r + 5}`] = 300 // typed, not a formula: matched by amount
          cells[`${cols.fixed}${r + 6}`] = { f: `SUM(${cols.fixed}${r + 3}:${cols.fixed}${r + 5})`, v: 2400 }
        },
      },
    )
    const april = result.records.filter((r) => r.month === '2025-04-01')
    expect(april.filter((r) => r.type === 'fixed').map((r) => r.amountCents)).toEqual([200000, 10000])
    expect(april.filter((r) => r.type === 'business_cost').map((r) => r.amountCents)).toContain(30000)
    expect(result.skipped.filter((s) => s.month === '2025-04-01').map((s) => s.reason)).toContain('copy of the RIPC BILLS total (imported from that block)')
    expect(formatReport(result)).toContain("Fixed rows skipped as a copy of another block's total, per year: 2024: 0 · 2025: 1 · 2026: 0")
  })

  it('skips a fixed row that copies another block total', () => {
    const result = run(
      {},
      {
        2026: (m, cells, r, cols) => {
          if (m !== 5) return
          cells[`E${r + 5}`] = 'Cópia'
          cells[`${cols.fixed}${r + 5}`] = { f: `${cols.variable}${r + 10}`, v: 80 }
          cells[`${cols.fixed}${r + 6}`] = { f: `SUM(${cols.fixed}${r + 3}:${cols.fixed}${r + 5})`, v: 2180 }
        },
      },
    )
    expect(result.skipped.filter((s) => s.month === '2026-06-01').map((s) => s.reason)).toContain('copy of the RETIRADA total (imported from that block)')
    expect(result.records.filter((r) => r.month === '2026-06-01' && r.type === 'fixed')).toHaveLength(2)
  })

  it('reports a missing year sheet', () => {
    const book = buildXlsx([fakeYear(2024, 'shifted', 0), fakeYear(2025, 'current', 0)])
    expect(analyze(book).problems).toEqual(['sheet "2026" not found'])
  })
})

describe('cards and statements', () => {
  it('chooses a card by month range', () => {
    const rule = [{ until: '2025-12-01', card: 'A' }, { from: '2026-01-01', card: 'B' }]
    expect(cardFor(rule, '2025-12-01')).toEqual({ card: 'A', branch: 1 })
    expect(cardFor(rule, '2026-01-01')).toEqual({ card: 'B', branch: 2 })
    expect(cardFor('C', '2024-01-01')).toEqual({ card: 'C', branch: 1 })
    expect(cardFor(undefined, '2024-01-01')).toBeNull()
  })

  it('applies a rule only when the month also has another label', () => {
    const rule = [{ withLabel: ['Cartão Y'], card: 'A' }, { until: '2025-12-01', card: 'A' }, { from: '2026-01-01', card: 'B' }]
    expect(cardFor(rule, '2026-03-01', new Set(['CARTAO Y']))).toEqual({ card: 'A', branch: 1 })
    expect(cardFor(rule, '2026-03-01', new Set(['OUTRO']))).toEqual({ card: 'B', branch: 3 })
    expect(cardFor(rule, '2025-03-01')).toEqual({ card: 'A', branch: 2 })
  })

  it('reports which rule chose each statement, and no collision when the labels go to different cards', () => {
    const map: ImportMap = {
      ...MAP,
      cards: {
        'Cartão X': [{ withLabel: ['cartão y'], card: 'Cartão A' }, { until: '2025-12-01', card: 'Cartão A' }, { from: '2026-01-01', card: 'Cartão B' }],
        'Cartão Y': 'Cartão B',
      },
    }
    const edit: Edit = (m, cells, _r, cols) => {
      if (m !== 2) return
      const r = 1 + m * ROWS_PER_MONTH
      cells[`I${r + 4}`] = 'cartão y' // a second card row in mar/2026; TOTAL moves down
      cells[`${cols.variable}${r + 4}`] = 100
      delete cells[`I${r + 5}`]
      delete cells[`${cols.variable}${r + 5}`]
    }
    const result = analyze(fakeWorkbook({ 2026: edit }), { map })
    const march = result.records.filter((r) => r.month === '2026-03-01' && r.type === 'card_statement')
    expect(march.map((r) => [r.card, r.cardBranch])).toEqual([
      ['Cartão A', 'CARTAO X#1'],
      ['Cartão B', 'CARTAO Y#1'],
    ])
    expect(result.records.find((r) => r.month === '2026-04-01' && r.type === 'card_statement')?.cardBranch).toBe('CARTAO X#3')
    expect(result.collisions).toEqual([])
    const report = formatReport(result)
    expect(report).toContain('Statements of one card in one month: none collide.')
    expect(report).toMatch(/ {3}1 {2}label \d#1 → card #1/)
  })

  it('adds up two rows of one card in one month into one statement', () => {
    const base: ImportRecord = { month: '2025-01-01', type: 'card_statement', name: 'x', amountCents: 100, paid: true, invoiceMonth: '2025-01-01', card: 'A', source: '2025!J4' }
    const merged = mergeStatements([base, { ...base, amountCents: 50, source: '2025!J5' }, { ...base, card: 'B', source: '2025!J6' }])
    expect(merged.records.map((r) => [r.card, r.amountCents, r.source])).toEqual([
      ['A', 150, '2025!J4+2025!J5'],
      ['B', 100, '2025!J6'],
    ])
    expect(merged.collisions).toEqual([{ month: '2025-01-01', card: 'A' }])
  })
})

describe('app state from a backup file', () => {
  const backup = {
    tables: {
      recurring_items: [{ start_month: '2026-12-01' }],
      month_entries: [{ month: '2027-01-01' }],
      transactions: [{ competence_month: '2026-11-01', import_batch: null }],
      accounts: [
        { id: '1', name: 'Conta', type: 'checking', archived: false, is_emergency_fund: false },
        { id: '2', name: 'cartão a', type: 'card', archived: false, is_emergency_fund: false },
        { id: '3', name: 'Cartão B', type: 'card', archived: true, is_emergency_fund: false },
      ],
    },
  }

  it('finds the first month with data like getHouseholdStartMonth', () => {
    const state = appStateFromBackup(backup)
    expect(state.startMonth).toBe('2026-11-01')
    expect(state.importedRows).toBe(0)
    expect(appStateFromBackup({ tables: {} }).startMonth).toBeNull()
  })

  it('lists the accounts the import needs that the household lacks', () => {
    const accounts: AppAccount[] = appStateFromBackup(backup).accounts
    const result = run({ app: appStateFromBackup(backup) })
    expect(result.needs).toEqual({ missingCards: ['Cartão B'], missingChecking: false, missingEmergencyFund: true })
    expect(accountNeeds([], accounts)).toEqual({ missingCards: [], missingChecking: false, missingEmergencyFund: false })
    expect(planMonths(result.records).at(-1)).toBe('2026-10-01')
  })

  it('warns when an earlier import already ran', () => {
    const state = appStateFromBackup({ tables: { transactions: [{ competence_month: '2024-01-01', import_batch: 'history-x' }] } })
    expect(run({ app: state }).problems).toEqual([
      'the household already holds 1 row(s) of an earlier history import: run --undo <batch> first',
    ])
  })

  it('keeps only the chosen household of a backup that holds several', () => {
    const file = {
      tables: {
        households: [{ id: 'h1' }, { id: 'h2' }],
        transactions: [
          { household_id: 'h1', account_id: 'a1', amount_cents: -100, type: 'expense', competence_month: '2026-12-01' },
          { household_id: 'h2', account_id: 'a2', amount_cents: -100, type: 'expense', competence_month: '2025-01-01' },
        ],
        accounts: [
          { household_id: 'h1', id: 'a1', name: 'Conta', type: 'checking', opening_balance_cents: 1000 },
          { household_id: 'h2', id: 'a2', name: 'Conta', type: 'checking', opening_balance_cents: 1000 },
        ],
      },
    }
    const state = appStateFromBackup(file, 'h1')
    expect(state.startMonth).toBe('2026-12-01')
    expect(state.accounts.map((a) => [a.id, a.openingBalanceCents])).toEqual([['a1', 1000]])
    expect(balancesOf(state)).toEqual({ a1: 900 })
  })
})

describe('validateRecords', () => {
  const base: ImportRecord = { month: '2025-01-01', type: 'fixed', name: 'Item', amountCents: 100, paid: true, source: '2025!F4' }

  it('accepts a well-formed record', () => {
    expect(validateRecords([base])).toEqual([])
  })

  it('rejects fractional cents, a month off day 1, out-of-period months and non-positive amounts', () => {
    expect(validateRecords([{ ...base, amountCents: 10.5 }])).toEqual(['2025!F4 (fixed): amount is not integer cents'])
    expect(validateRecords([{ ...base, month: '2025-01-15' }])).toEqual(['2025!F4 (fixed): month is not the 1st of a month'])
    expect(validateRecords([{ ...base, month: '2026-12-01' }])).toEqual(['2025!F4 (fixed): month outside jan/2024–nov/2026'])
    expect(validateRecords([{ ...base, amountCents: 0 }])).toEqual(['2025!F4 (fixed): amount must be positive'])
  })

  it('applies the statement rules: a card, due month = sheet month, one per card and month', () => {
    const statement: ImportRecord = { ...base, type: 'card_statement', invoiceMonth: '2025-01-01', card: 'A' }
    expect(validateRecords([{ ...statement, invoiceMonth: '2025-02-01' }])).toEqual([
      '2025!F4 (card_statement): statement due month differs from the sheet month',
    ])
    expect(validateRecords([statement, { ...statement, source: '2025!J5' }])).toEqual([
      '2025!J5 (card_statement): second statement for the same card in one month',
    ])
  })
})

describe('report', () => {
  it('hides item names unless asked, and amounts when redacted', () => {
    const analysis = run()
    const plain = formatReport(analysis, { verbose: true })
    expect(plain).toContain('R$ 10.000,00')
    expect(plain).toContain('App cutoff: UNKNOWN')
    expect(plain).not.toContain('Cartão A')
    expect(formatReport(analysis, { names: true })).toContain('card "Cartão A"')
    const redacted = formatReport(analysis, { redact: true })
    expect(redacted).not.toMatch(/R\$ \d/)
    expect(redacted).toContain('R$ •••')
  })

  it('states the cutoff when the app start is known', () => {
    expect(formatReport(run({ app: { startMonth: '2026-12-01' } }))).toContain("App cutoff: the app's first month with data is dez/2026")
  })

})

describe('main: dry run, --write and --undo', () => {
  const HOUSEHOLD = '00000000-0000-4000-8000-0000000000aa'
  const WRITE_MAP: ImportMap = { ...MAP, cardDays: { 'Cartão B': { closingDay: 25, dueDay: 5 } } }
  const files: Record<string, Buffer> = {
    'sheet.xlsx': fakeWorkbook(),
    'map.json': Buffer.from(JSON.stringify(WRITE_MAP)),
  }
  const read = (path: string) => {
    const file = files[path]
    if (!file) throw new Error(`no fake file ${path}`)
    return file
  }
  const app = (): AppState => ({
    startMonth: '2026-12-01',
    accounts: [
      { id: 'c1', name: 'Conta corrente', type: 'checking', archived: false, isEmergencyFund: false, openingBalanceCents: 1000, closingDay: null, dueDay: null },
      { id: 'k1', name: 'Cartão A', type: 'card', archived: false, isEmergencyFund: false, openingBalanceCents: 0, closingDay: 25, dueDay: 5 },
      { id: 'f1', name: 'Reserva', type: 'savings', archived: false, isEmergencyFund: true, openingBalanceCents: 0, closingDay: null, dueDay: null },
    ],
    movements: [],
    importedRows: 0,
  })
  const fakeDb = (state: AppState | null) => {
    const sent: unknown[] = []
    const db = {
      sent,
      readState: async () => ({ exists: state !== null, state: state ?? app() }),
      importBatch: async (payload: unknown) => {
        sent.push(payload)
        const before = balancesOf(state!)
        return { batch_id: 'history-000000000000', counts: {}, opening_deltas: {}, balances_before: before, balances_after: before, start_month: '2023-12-01' }
      },
      undoBatch: async () => ({ batch_id: 'history-000000000000', counts: {}, balances_before: {}, balances_after: {} }),
    }
    return db
  }
  const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {})

  it('refuses unclear invocations', async () => {
    const error = quiet()
    expect(await main(['--write', 'sheet.xlsx'], { readFile: read })).toBe(2) // no household
    expect(await main(['--create-accounts', 'sheet.xlsx'], { readFile: read })).toBe(2) // without --write
    expect(await main(['--write', 'sheet.xlsx', '--household', HOUSEHOLD, '--backup', 'b.json'], { readFile: read })).toBe(2)
    expect(await main(['--household', 'not-a-uuid', 'sheet.xlsx'], { readFile: read })).toBe(2)
    expect(await main(['--undo', 'history-000000000000'], { readFile: read })).toBe(2) // no household
    expect(await main([])).toBe(2)
    error.mockRestore()
  })

  it('asks for --household when the backup holds several households', async () => {
    const error = quiet()
    files['two.json'] = Buffer.from(JSON.stringify({ tables: { households: [{ id: 'h1' }, { id: 'h2' }] } }))
    expect(await main(['sheet.xlsx', '--map', 'map.json', '--backup', 'two.json'], { readFile: read, out: () => {} })).toBe(2)
    expect(error.mock.calls[0]?.[0]).toMatch(/holds 2 households: pass --household/)
    error.mockRestore()
  })

  it('refuses a household that does not exist', async () => {
    const error = quiet()
    const db = fakeDb(null)
    expect(await main(['sheet.xlsx', '--map', 'map.json', '--write', '--household', HOUSEHOLD], { readFile: read, db: () => db, out: () => {} })).toBe(1)
    expect(db.sent).toEqual([])
    error.mockRestore()
  })

  it('writes one batch after IMPORTAR 35 MESES, creating the missing card out of use', async () => {
    const db = fakeDb(app())
    const asked: string[] = []
    const lines: string[] = []
    const code = await main(['sheet.xlsx', '--map', 'map.json', '--write', '--create-accounts', '--household', HOUSEHOLD], {
      readFile: read,
      db: () => db,
      confirm: async (_q, expected) => (asked.push(expected), true),
      out: (line) => lines.push(line),
    })
    expect(code).toBe(0)
    expect(asked).toEqual(['IMPORTAR 35 MESES'])
    expect(db.sent).toHaveLength(1)
    const payload = db.sent[0] as import('./write.ts').HistoryPayload
    expect(payload.household_id).toBe(HOUSEHOLD)
    expect(payload.new_accounts).toEqual([expect.objectContaining({ type: 'card', name: 'Cartão B', in_use: false, closing_day: 25, due_day: 5 })])
    expect(payload.statements).toHaveLength(35)
    expect(payload.opening_deltas).toEqual({ c1: payload.statements.reduce((a, s) => a + s.amount_cents, 0) })
    expect(payload.balances).toHaveLength(36)
    expect(payload.owner_salary).toMatchObject({ start_month: '2025-01-01', end_month: '2026-11-01' })
    expect(lines.join('\n')).toContain('Every balance is identical.')
  })

  it('writes nothing when the missing card needs --create-accounts, or the confirmation is not typed', async () => {
    const db = fakeDb(app())
    const deps = { readFile: read, db: () => db, out: () => {} }
    expect(await main(['sheet.xlsx', '--map', 'map.json', '--write', '--household', HOUSEHOLD], { ...deps, confirm: async () => true })).toBe(1)
    expect(await main(['sheet.xlsx', '--map', 'map.json', '--write', '--create-accounts', '--household', HOUSEHOLD], { ...deps, confirm: async () => false })).toBe(1)
    expect(db.sent).toEqual([])
  })

  it('refuses to write when an earlier batch is in the household', async () => {
    const db = fakeDb({ ...app(), importedRows: 4 })
    const lines: string[] = []
    const code = await main(['sheet.xlsx', '--map', 'map.json', '--write', '--create-accounts', '--household', HOUSEHOLD], {
      readFile: read,
      db: () => db,
      confirm: async () => true,
      out: (line) => lines.push(line),
    })
    expect(code).toBe(1)
    expect(db.sent).toEqual([])
    expect(lines.join('\n')).toContain('run --undo <batch> first')
  })

  it('a dry run from a backup plans the write and sends nothing', async () => {
    files['backup.json'] = Buffer.from(
      JSON.stringify({
        tables: {
          households: [{ id: HOUSEHOLD }],
          accounts: app().accounts.map((a) => ({ household_id: HOUSEHOLD, id: a.id, name: a.name, type: a.type, is_emergency_fund: a.isEmergencyFund, opening_balance_cents: a.openingBalanceCents, closing_day: a.closingDay, due_day: a.dueDay })),
          transactions: [{ household_id: HOUSEHOLD, account_id: 'c1', amount_cents: -10, type: 'expense', competence_month: '2026-12-01' }],
        },
      }),
    )
    const lines: string[] = []
    const code = await main(['sheet.xlsx', '--map', 'map.json', '--backup', 'backup.json', '--redact'], { readFile: read, out: (line) => lines.push(line) })
    const text = lines.join('\n')
    expect(text).toContain('WRITE PLAN')
    expect(text).toContain('Months: jan/2024–nov/2026 (35) · month-end balances: dez/2023–nov/2026 (36)')
    expect(text).toContain("OK   every account's balance today is identical before and after, to the cent")
    expect(text).toContain('--write needs --create-accounts')
    expect(code).toBe(1)
  })
})

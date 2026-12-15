// Compares what the importer read with the totals the sheet itself shows (T20). A mismatch is
// reported, never fixed: it usually means a total that leaves rows out or was typed over.
import { type Month } from '../../src/domain/month.ts'
import { signedTerms, UnsupportedFormula } from './formula.ts'
import { type RawBlock, type RawMonth } from './layout.ts'
import type { ImportRecord } from './mapping.ts'

export type Mismatch = {
  month: Month
  check: string
  sheetCents: number | null
  computedCents: number
  note: string | null
}

function coverageNote(block: RawBlock): string | null {
  const total = block.total
  if (!total) return null
  if (total.formula === null) return 'the total is a typed number, not a formula'
  if (total.formula === '') return null
  try {
    const terms = signedTerms(total.formula)
    const left = block.rows.filter((row) => row.cents !== null && row.cents !== 0 && !terms.has(row.ref)).length
    return left > 0 ? `the total's formula leaves out ${left} of the block's rows` : null
  } catch (error) {
    if (error instanceof UnsupportedFormula) return 'the total uses a formula the importer does not read'
    throw error
  }
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0)
}

/**
 * One entry per check that does not match, in month order, for the months being imported. The
 * savings block is not checked: only its "Mês Anterior" is imported, as the previous month's balance (ADR-060).
 */
export function reconcile(months: RawMonth[], records: ImportRecord[]): Mismatch[] {
  const mismatches: Mismatch[] = []
  const monthsInRecords = new Set(records.map((r) => r.month))

  for (const raw of months) {
    if (!monthsInRecords.has(raw.month)) continue
    const month = raw.month
    for (const block of raw.blocks) {
      if (block.kind === 'income') {
        // Every row added in SALDO FINAL (revenue or personal income) − every business cost,
        // owner's salary included (ADR-031): the app's net profit when all rows are revenue.
        const sources = new Set(block.rows.map((r) => r.source))
        const own = records.filter((r) => sources.has(r.source))
        const revenue = sum(own.filter((r) => r.type !== 'business_cost').map((r) => r.amountCents))
        const costs = sum(own.filter((r) => r.type === 'business_cost').map((r) => r.amountCents))
        const salary = sum(own.filter((r) => r.isOwnerSalary).map((r) => r.amountCents))
        const computed = revenue - costs
        const sheet = block.total?.cents ?? null
        if (sheet !== computed) {
          let note = coverageNote(block)
          if (sheet !== null && salary > 0 && sheet - computed === salary) note = "the sheet's SALDO FINAL does not subtract the owner's salary"
          if (own.some((r) => r.pending === 'income-outside-formula')) note = `${note ? `${note}; ` : ''}some rows are outside the formula`
          mismatches.push({ month, check: `${block.header}: income − costs vs ${block.total ? 'SALDO FINAL/Total' : '(no total)'}`, sheetCents: sheet, computedCents: computed, note })
        }
        continue
      }
      if (block.kind === 'savings') continue // only the month-end balance is imported, from the next month (ADR-060)
      if (!block.total) continue
      const computed = sum(block.rows.map((r) => r.cents ?? 0))
      if (computed !== block.total.cents) {
        mismatches.push({ month, check: `${block.header}: rows vs TOTAL`, sheetCents: block.total.cents, computedCents: computed, note: coverageNote(block) })
      }
    }
  }
  return mismatches
}

// Reads the small arithmetic formulas of the spreadsheet's totals ("(B3+B4)-SUM(B5:B10)",
// "B4+B9", "SUM(F4:F23)") as a signed list of same-sheet cells: B3 +1, B5 −1… Anything else
// (other sheets, functions other than SUM, products) is reported as unsupported, never guessed.
import { cellRef, columnName, columnNumber, splitRef } from './xlsx.ts'

/** Cell → coefficient (+1 added, −1 subtracted, 2 added twice…). */
export type Terms = Map<string, number>

export class UnsupportedFormula extends Error {}

type Token = { kind: 'ref' | 'range' | 'num' | 'op' | 'sum'; text: string }

function tokenize(formula: string): Token[] {
  const tokens: Token[] = []
  const pattern = /\s*(?:(SUM)\s*\(|(\$?[A-Z]+\$?\d+:\$?[A-Z]+\$?\d+)|(\$?[A-Z]+\$?\d+)|(\d+(?:\.\d+)?)|([-+(),;]))/y
  let index = 0
  const text = formula.replace(/^=/, '').trim()
  while (index < text.length) {
    pattern.lastIndex = index
    const match = pattern.exec(text)
    if (!match) throw new UnsupportedFormula(`Unsupported formula: ${formula}`)
    index = pattern.lastIndex
    if (match[1]) tokens.push({ kind: 'sum', text: 'SUM(' })
    else if (match[2]) tokens.push({ kind: 'range', text: match[2].replace(/\$/g, '') })
    else if (match[3]) tokens.push({ kind: 'ref', text: match[3].replace(/\$/g, '') })
    else if (match[4]) tokens.push({ kind: 'num', text: match[4] })
    else tokens.push({ kind: 'op', text: match[5]! })
  }
  return tokens
}

/** Every cell of a range, row by row: "B3:B5" → B3, B4, B5. */
export function expandRange(range: string): string[] {
  const [from, to] = range.split(':') as [string, string]
  const a = splitRef(from)
  const b = splitRef(to)
  const cells: string[] = []
  for (let row = Math.min(a.row, b.row); row <= Math.max(a.row, b.row); row++) {
    const first = Math.min(columnNumber(a.column), columnNumber(b.column))
    const last = Math.max(columnNumber(a.column), columnNumber(b.column))
    for (let col = first; col <= last; col++) cells.push(cellRef(columnName(col), row))
  }
  return cells
}

function add(terms: Terms, ref: string, coefficient: number): void {
  const next = (terms.get(ref) ?? 0) + coefficient
  if (next === 0) terms.delete(ref)
  else terms.set(ref, next)
}

/**
 * Signed cells of a formula made of cell references, ranges inside SUM, + − and parentheses.
 * Literal numbers are not allowed (a total that adds a typed number is not a plain total).
 */
export function signedTerms(formula: string): Terms {
  const tokens = tokenize(formula)
  let position = 0
  const peek = () => tokens[position]

  function expression(sign: number, terms: Terms): void {
    term(sign, terms)
    while (peek()?.kind === 'op' && (peek()!.text === '+' || peek()!.text === '-')) {
      const op = tokens[position++]!.text
      term(op === '-' ? -sign : sign, terms)
    }
  }

  function term(sign: number, terms: Terms): void {
    const token = tokens[position++]
    if (!token) throw new UnsupportedFormula(`Unsupported formula: ${formula}`)
    if (token.kind === 'op' && token.text === '-') return term(-sign, terms)
    if (token.kind === 'op' && token.text === '+') return term(sign, terms)
    if (token.kind === 'ref') return add(terms, token.text, sign)
    if (token.kind === 'op' && token.text === '(') {
      expression(sign, terms)
      if (tokens[position++]?.text !== ')') throw new UnsupportedFormula(`Unbalanced formula: ${formula}`)
      return
    }
    if (token.kind === 'sum') {
      for (;;) {
        const arg = peek()
        if (arg?.kind === 'range') {
          position++
          for (const ref of expandRange(arg.text)) add(terms, ref, sign)
        } else {
          expression(sign, terms)
        }
        const next = tokens[position++]
        if (next?.text === ')') return
        if (next?.text !== ',' && next?.text !== ';') throw new UnsupportedFormula(`Unsupported SUM: ${formula}`)
      }
    }
    throw new UnsupportedFormula(`Unsupported formula: ${formula}`)
  }

  const terms: Terms = new Map()
  expression(1, terms)
  if (position !== tokens.length) throw new UnsupportedFormula(`Unsupported formula: ${formula}`)
  return terms
}

/**
 * Like signedTerms, but replaces a referenced cell by its own formula when `inline` returns one
 * (a subtotal row inside the same block), so "B4+B9" with B9 = "B3-SUM(B4:B8)" becomes B3 − B5…B8.
 */
export function expandedTerms(formula: string, inline: (ref: string) => string | null, depth = 0): Terms {
  if (depth > 5) throw new UnsupportedFormula(`Formula nests too deep: ${formula}`)
  const result: Terms = new Map()
  for (const [ref, coefficient] of signedTerms(formula)) {
    const inner = inline(ref)
    if (inner === null) add(result, ref, coefficient)
    else for (const [innerRef, c] of expandedTerms(inner, inline, depth + 1)) add(result, innerRef, coefficient * c)
  }
  return result
}

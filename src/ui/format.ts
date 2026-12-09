import { formatBRL } from '../domain/money.ts'

/** UI money text: "R$ 1.234,56"; negatives use a true minus sign, "−R$ 85,00" (DESIGN.md voice). */
export function formatAmount(cents: number): string {
  return formatBRL(cents).replace(/^-/, '−')
}

// 13 digits keeps cents well inside Number.MAX_SAFE_INTEGER (R$ 99 bilhões).
const MAX_DIGITS = 13

/** Cents from whatever the user typed: only the digits count ("R$ 1.234,567" → 1234567). */
export function centsFromInput(raw: string): number {
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '').slice(0, MAX_DIGITS)
  return digits ? Number(digits) : 0
}

/** Largest amount the "+ Gasto" keypad builds: R$ 99.999.999,99. */
const KEYPAD_MAX_CENTS = 9_999_999_999

/** Cash-register keypad: digits ("0"–"9", "00") shift in from the right; "backspace" drops the last one. */
export function pressKey(cents: number, key: string): number {
  if (key === 'backspace') return Math.floor(cents / 10)
  const next = key === '00' ? cents * 100 : cents * 10 + Number(key)
  return next > KEYPAD_MAX_CENTS ? cents : next
}

/** "2026-12-05" → "05/12". */
export function shortDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`
}

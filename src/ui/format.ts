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

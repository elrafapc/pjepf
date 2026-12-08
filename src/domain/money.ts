// Money is always integer cents (ADR-005). Parsing and formatting for BRL live here.

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/**
 * Rounds to the nearest integer, halves away from zero (2.5 → 3, -2.5 → -3).
 * Used whenever a computation produces fractional cents (e.g. 10% of 123455 → 12346).
 * The value is first trimmed to 9 decimals to absorb binary float noise (1.005 * 100).
 */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError(`Cannot round ${value}`)
  const abs = Number(Math.abs(value).toFixed(9))
  const rounded = Math.round(abs)
  return value < 0 ? -rounded || 0 : rounded
}

const BRL_PATTERN = /^(-)?(?:R\$)?\s*(-)?(\d{1,3}(?:\.\d{3})+|\d+)?(?:,(\d*))?$/

/**
 * Parses a pt-BR amount ("1.234,56", "R$ 1.234,56", "-10", "0,5") into cents.
 * More than two decimal digits are rounded half up. Throws on invalid input.
 */
export function parseBRL(input: string): number {
  const text = input.replace(/\u00a0/g, ' ').trim()
  const match = BRL_PATTERN.exec(text)
  const [, signBefore, signAfter, intPart, decPart] = match ?? []
  if (!match || (signBefore && signAfter) || (intPart === undefined && !decPart)) {
    throw new Error(`Invalid BRL amount: "${input}"`)
  }

  const integer = Number((intPart ?? '0').replace(/\./g, ''))
  const decimals = decPart ?? ''
  let cents = integer * 100 + Number(decimals.slice(0, 2).padEnd(2, '0'))
  if (decimals.length > 2 && Number(decimals[2]) >= 5) cents += 1

  if (!Number.isSafeInteger(cents)) throw new RangeError(`Amount too large: "${input}"`)
  return signBefore || signAfter ? -cents || 0 : cents
}

/** Formats cents as BRL: 123456 → "R$ 1.234,56", -500 → "-R$ 5,00". */
export function formatBRL(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`Cents must be an integer: ${cents}`)
  // Intl uses a non-breaking space after "R$"; normalize to a regular space.
  return BRL.format(cents / 100).replace(/\u00a0/g, ' ')
}

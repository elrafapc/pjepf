// A month is the ISO date of its first day: "2026-12-01". Pure string/integer
// arithmetic, no Date objects, so time zones never shift a month.

export type Month = string

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])-01$/
const LABELS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'] as const

function parts(month: Month): { year: number; index: number } {
  const match = MONTH_PATTERN.exec(month)
  if (!match) throw new Error(`Invalid month: "${month}" (expected YYYY-MM-01)`)
  return { year: Number(match[1]), index: Number(match[2]) - 1 }
}

function build(year: number, index: number): Month {
  return `${String(year).padStart(4, '0')}-${String(index + 1).padStart(2, '0')}-01`
}

export function isMonth(value: string): value is Month {
  return MONTH_PATTERN.test(value)
}

/** Month containing an ISO date ("2026-12-15" → "2026-12-01"). */
export function monthOf(isoDate: string): Month {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(isoDate)
  const month = match ? `${match[1]}-${match[2]}-01` : ''
  if (!isMonth(month)) throw new Error(`Invalid date: "${isoDate}" (expected YYYY-MM-DD)`)
  return month
}

/** Current month in local time. */
export function currentMonth(now: Date = new Date()): Month {
  return build(now.getFullYear(), now.getMonth())
}

export function addMonths(month: Month, count: number): Month {
  if (!Number.isInteger(count)) throw new RangeError(`Month count must be an integer: ${count}`)
  const { year, index } = parts(month)
  const total = year * 12 + index + count
  return build(Math.floor(total / 12), ((total % 12) + 12) % 12)
}

/** Negative if a < b, 0 if equal, positive if a > b. */
export function compareMonths(a: Month, b: Month): number {
  const pa = parts(a)
  const pb = parts(b)
  return pa.year * 12 + pa.index - (pb.year * 12 + pb.index)
}

/** Whole months from a to b: positive when b is later. */
export function monthsBetween(a: Month, b: Month): number {
  return compareMonths(b, a)
}

/** "2026-12-01" → "dez/2026". */
export function monthLabel(month: Month): string {
  const { year, index } = parts(month)
  return `${LABELS[index]}/${year}`
}

/** Inclusive on both ends; no end means open-ended. */
export function isBetween(month: Month, start: Month, end?: Month | null): boolean {
  if (compareMonths(month, start) < 0) return false
  return end == null || compareMonths(month, end) <= 0
}

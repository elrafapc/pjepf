// Percentage-based items (ADR-026). Pure.
//
// A percent item's month amount = percent × that month's base, rounded half up, never below 0.
// Bases are resolved in dependency order, so a base that changes in the month carries through:
//   1. gross revenue        = business revenue items (always fixed)
//   2. percent business costs (base: gross revenue only)
//   3. net profit, personal income (src/domain/business.ts), now with every business cost known
//   4. percent personal outflows (base: net profit or personal income)
// A month entry's amount still wins (ADR-006); for a percent item the app only writes 0 ("Pular este mês").
// A paid line keeps the amount its transaction moved (amountFromPayment) and is never recomputed.

import { netProfit, personalIncome } from './business.ts'
import { roundHalfUp } from './money.ts'
import type { ItemKind, MonthItem } from './recurrence.ts'

export type AmountType = 'fixed' | 'percent'
export type PercentBase = 'gross_revenue' | 'net_profit' | 'personal_income'

/** 100% in basis points. */
export const FULL_PERCENT = 10_000

/** Bases a kind may use; empty = always fixed. */
export function allowedBases(kind: ItemKind): PercentBase[] {
  if (kind === 'business_cost') return ['gross_revenue']
  if (kind === 'fixed' || kind === 'other_outflow') return ['net_profit', 'personal_income']
  return []
}

export function isValidPercent(basisPoints: number): boolean {
  return Number.isInteger(basisPoints) && basisPoints >= 1 && basisPoints <= FULL_PERCENT
}

/** basisPoints of baseCents, rounded half up; 0 when the base is negative (a loss). */
export function percentOf(baseCents: number, basisPoints: number): number {
  if (baseCents <= 0) return 0
  return roundHalfUp((baseCents * basisPoints) / FULL_PERCENT)
}

/** "10" → 1000, "6,5" → 650, "0,25%" → 25. Null when not a percent between 0,01 and 100. */
export function parsePercent(input: string): number | null {
  const match = /^(\d{1,3})(?:[,.](\d{0,2}))?\s*%?$/.exec(input.trim())
  if (!match) return null
  const basisPoints = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return isValidPercent(basisPoints) ? basisPoints : null
}

/** 1000 → "10", 650 → "6,5", 25 → "0,25" (pt-BR, no % sign). */
export function percentNumber(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / 100)
  const decimals = String(basisPoints % 100).padStart(2, '0').replace(/0+$/, '')
  return decimals ? `${whole},${decimals}` : String(whole)
}

/** 1000 → "10%". */
export function formatPercent(basisPoints: number): string {
  return `${percentNumber(basisPoints)}%`
}

const BASE_PHRASES: Record<PercentBase, string> = {
  gross_revenue: 'da receita do CNPJ',
  net_profit: 'do lucro do CNPJ',
  personal_income: 'da renda pessoal',
}

/** Row caption: "10% da renda pessoal". */
export function percentCaption(basisPoints: number, base: PercentBase): string {
  return `${formatPercent(basisPoints)} ${BASE_PHRASES[base]}`
}

/** Base totals of a month. */
type MonthBases = Record<PercentBase, number>

function grossRevenue(items: readonly MonthItem[]): number {
  return items.reduce((total, item) => (item.kind === 'business_revenue' ? total + item.amountCents : total), 0)
}

/** Fills in the amount of percent items that have no month entry amount. Other items are returned as they are. */
export function resolvePercentAmounts(items: readonly MonthItem[]): MonthItem[] {
  const computes = (item: MonthItem) =>
    item.amountType === 'percent' &&
    item.amountSource !== 'entry' &&
    !item.amountFromPayment &&
    item.percent !== null &&
    item.base !== null

  const apply = (list: readonly MonthItem[], bases: Partial<MonthBases>, kinds: readonly ItemKind[]) =>
    list.map((item) => {
      if (!computes(item) || !kinds.includes(item.kind)) return item
      const base = bases[item.base!]
      return base === undefined ? item : { ...item, amountCents: percentOf(base, item.percent!) }
    })

  const withCosts = apply(items, { gross_revenue: grossRevenue(items) }, ['business_cost'])
  const bases: Partial<MonthBases> = { net_profit: netProfit(withCosts), personal_income: personalIncome(withCosts) }
  return apply(withCosts, bases, ['fixed', 'other_outflow'])
}


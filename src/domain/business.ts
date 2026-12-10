// Income of a month (ADR-007, ADR-017). Pure: works on the items buildMonth returns.
//
//   net profit      = business revenue − business costs (owner's salary is a business cost)
//   personal income = owner's salary + net profit (base of percent items and budget)
//   personal-income items ("Entradas pessoais", ADR-016) stay out of both
//
// Amounts are the planned ones; status only tells what is still to be received.

import type { EntryStatus, ItemKind } from './recurrence.ts'

export type IncomeItem = {
  kind: ItemKind
  amountCents: number
  isOwnerSalary: boolean
  status: EntryStatus
}

function sum(items: readonly IncomeItem[], test: (item: IncomeItem) => boolean): number {
  return items.reduce((total, item) => (test(item) ? total + item.amountCents : total), 0)
}

export function businessRevenue(items: readonly IncomeItem[]): number {
  return sum(items, (item) => item.kind === 'business_revenue')
}

/** All business costs, the owner's salary included. */
export function businessCosts(items: readonly IncomeItem[]): number {
  return sum(items, (item) => item.kind === 'business_cost')
}

export function ownerSalary(items: readonly IncomeItem[]): number {
  return sum(items, (item) => item.kind === 'business_cost' && item.isOwnerSalary)
}

/** Revenue − costs; negative when the business lost money. */
export function netProfit(items: readonly IncomeItem[]): number {
  return businessRevenue(items) - businessCosts(items)
}

/** "Entradas pessoais": money outside the business; not in net profit, the base of percent items or the budget base (ADR-016). */
export function otherIncome(items: readonly IncomeItem[]): number {
  return sum(items, (item) => item.kind === 'personal_income')
}

/** Owner's salary + net profit. Personal-income items are not part of it (ADR-016). */
export function personalIncome(items: readonly IncomeItem[]): number {
  return ownerSalary(items) + netProfit(items)
}

/** Business revenue not yet marked received ("a receber"). */
export function revenueToReceive(items: readonly IncomeItem[]): number {
  return sum(items, (item) => item.kind === 'business_revenue' && item.status === 'pending')
}

/**
 * "Registrar distribuição" prefill (ADR-031): what is still to distribute this month, capped at
 * what the business account holds; never below 0.
 */
export function suggestedDistribution(businessBalanceCents: number, netProfitCents: number, distributedCents: number): number {
  return Math.max(Math.min(businessBalanceCents, netProfitCents - distributedCents), 0)
}

/**
 * What is still to come to the owner (Renda pessoal "a receber", ADR-038): the owner's salary not
 * yet received plus the profit not yet distributed. Business revenue is never part of it.
 */
export function personalToReceive(items: readonly IncomeItem[], distributedCents: number): number {
  const salary = sum(items, (item) => item.kind === 'business_cost' && item.isOwnerSalary && item.status === 'pending')
  return salary + Math.max(netProfit(items) - distributedCents, 0)
}

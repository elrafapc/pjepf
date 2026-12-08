// Income of a month (ADR-007, ADR-017). Pure: works on the items buildMonth returns.
//
//   net profit      = business revenue − business costs (owner's salary is a business cost)
//   personal income = owner's salary + net profit + other personal income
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

/** Personal income outside the business (salary, other recurring or one-off income). */
export function otherIncome(items: readonly IncomeItem[]): number {
  return sum(items, (item) => item.kind === 'personal_income')
}

export function personalIncome(items: readonly IncomeItem[]): number {
  return ownerSalary(items) + netProfit(items) + otherIncome(items)
}

/** Business revenue not yet marked received ("a receber"). */
export function revenueToReceive(items: readonly IncomeItem[]): number {
  return sum(items, (item) => item.kind === 'business_revenue' && item.status === 'pending')
}

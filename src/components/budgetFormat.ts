import { formatShare, type BudgetValue } from '../domain/budget.ts'

/** A budget value as typed: "30,6%" or "R$ 6.000,00". `money` is the masking formatter (useMoneyText). */
export function formatValue(value: BudgetValue, money: (cents: number) => string): string {
  return value.type === 'percent' ? formatShare(value.value) : money(value.value)
}

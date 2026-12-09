import { formatShare, type BudgetValue } from '../domain/budget.ts'
import { formatAmount } from '../ui/format.ts'

/** A budget value as typed: "30,6%" or "R$ 6.000,00". */
export function formatValue(value: BudgetValue): string {
  return value.type === 'percent' ? formatShare(value.value) : formatAmount(value.value)
}

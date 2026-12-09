import type { BudgetGroup } from '../domain/budget.ts'

/** pt-BR names of the budget groups (SCREENS.md: "Fixos · 28%"). */
export const GROUP_LABELS: Record<BudgetGroup, string> = {
  fixed: 'Fixos',
  cards: 'Cartões',
  daily: 'Dia a dia',
  contributions: 'Contribuições',
  savings: 'Poupança',
  other: 'Outros',
}

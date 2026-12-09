// What Início (T17) and Mês → Plano compute from the same inputs, so their numbers always match.
// Pure: everything comes from the arguments.

import { buildBudget, type Budget, type BudgetInput, type BudgetRow } from './budget.ts'
import { dateOfDay, daysInMonth } from './dashboard.ts'
import { statementDates, statementSummary, type CardDays, type CardTransaction } from './installments.ts'
import { compareMonths, type Month } from './month.ts'
import { isOutflow, type OutflowKind } from './outflows.ts'
import { projectMonthEnd, type Projection } from './projection.ts'
import type { MonthItem } from './recurrence.ts'

export type MonthPlanInput = Omit<BudgetInput, 'cards'> & {
  cards: BudgetInput['cards'] & { remainingCents: number }
  /** Null when the household has no checking account yet. */
  checkingBalanceCents: number | null
  /** Distributed from the Conta PJ to checking in the month (ADR-031). */
  profitDistributedCents: number
}

export type MonthPlan = {
  budget: Budget
  /** The Poupança row; undefined without the group. */
  savings: BudgetRow | undefined
  /** Null without a checking account. */
  projection: Projection | null
}

/** The month's budget (ADR-030) and the month-end projection that depends on it (ADR-025). */
export function buildMonthPlan(input: MonthPlanInput): MonthPlan {
  const budget = buildBudget(input)
  const savings = budget.rows.find((row) => row.group.kind === 'savings')
  const projection =
    input.checkingBalanceCents === null
      ? null
      : projectMonthEnd({
          checkingBalanceCents: input.checkingBalanceCents,
          items: input.items,
          profitDistributedCents: input.profitDistributedCents,
          cardsRemainingCents: input.cards.remainingCents,
          envelopeCents: budget.envelopeCents,
          dailySpentCents: input.dailySpentCents,
          savingsPlannedCents: savings?.plannedCents ?? 0,
          savingsTransferredCents: input.savingsTransferredCents,
        })
  return { budget, savings, projection }
}

export type Bill =
  | {
      type: 'item'
      key: string
      name: string
      kind: OutflowKind
      amountCents: number
      /** Null = the item has no due day. */
      dueDate: string | null
      /** "10% da renda pessoal"; percent items only. */
      percent: number | null
      base: MonthItem['base']
    }
  | { type: 'card'; key: string; name: string; amountCents: number; dueDate: string }

type BillItem = Pick<
  MonthItem,
  'kind' | 'name' | 'amountCents' | 'status' | 'entryId' | 'recurringItemId' | 'dueDay'
> &
  Partial<Pick<MonthItem, 'percent' | 'base'>>
type BillCard = CardDays & { id: string; name: string }

/**
 * "A pagar": pending fixed and other outflows, plus what is left on the card statements due in the
 * month, by due date; items without a due day come last, in the month's order (ADR-038).
 */
export function unpaidBills(
  items: readonly BillItem[],
  cards: readonly BillCard[],
  statementTransactions: readonly (CardTransaction & { accountId: string })[],
  month: Month,
): Bill[] {
  const statements: Extract<Bill, { type: 'card' }>[] = []
  for (const card of cards) {
    const { remainingCents } = statementSummary(
      statementTransactions.filter((transaction) => transaction.accountId === card.id),
      month,
    )
    if (remainingCents <= 0) continue
    const { dueDate } = statementDates(month, card)
    statements.push({ type: 'card', key: card.id, name: card.name, amountCents: remainingCents, dueDate })
  }
  const pending = items
    .filter((item) => isOutflow(item) && item.status === 'pending' && item.amountCents > 0)
    .map(
      (item, index): Bill => ({
        type: 'item',
        key: item.entryId ?? item.recurringItemId ?? `${item.name}-${index}`,
        name: item.name,
        kind: item.kind as OutflowKind,
        amountCents: item.amountCents,
        dueDate: item.dueDay ? dateOfDay(month, item.dueDay) : null,
        percent: item.percent ?? null,
        base: item.base ?? null,
      }),
    )
  // Dates are 'YYYY-MM-DD', so this one sorts after every real date.
  const last = '9999-99-99'
  return [...statements, ...pending].sort((a, b) => (a.dueDate ?? last).localeCompare(b.dueDate ?? last))
}

export type Unidentified = {
  /** Signed cents of the month's checking adjustments (negative = spending never logged). */
  checkingCents: number
  /** Signed cents of the adjustments on the month's card statements. */
  cardsCents: number
  totalCents: number
}

type AdjustmentTransaction = { accountId: string; type: string; amountCents: number }

/**
 * "Não identificado" of a month (ADR-009, ADR-036): only reconciliation adjustments, i.e. the
 * checking ones ("Conferir saldo") dated in the month and the card ones ("Informar fatura real")
 * on the statements due in it. Pre-loaded statements and purchases never count.
 */
export function unidentified(
  monthTransactions: readonly (AdjustmentTransaction & { date: string })[],
  statementTransactions: readonly (AdjustmentTransaction & { invoiceMonth: Month | null })[],
  checkingId: string | null,
  cardIds: readonly string[],
  month: Month,
): Unidentified {
  const sum = (list: readonly AdjustmentTransaction[]) => list.reduce((total, t) => total + t.amountCents, 0)
  const checkingCents = sum(
    monthTransactions.filter(
      (t) => t.type === 'adjustment' && t.accountId === checkingId && t.date.slice(0, 7) === month.slice(0, 7),
    ),
  )
  const cardsCents = sum(
    statementTransactions.filter(
      (t) =>
        t.type === 'adjustment' &&
        cardIds.includes(t.accountId) &&
        t.invoiceMonth !== null &&
        compareMonths(t.invoiceMonth, month) === 0,
    ),
  )
  return { checkingCents, cardsCents, totalCents: checkingCents + cardsCents }
}

/** More than 5% of the envelope, in either direction (SCOPE.md success metric). */
export function isUnidentifiedHigh(totalCents: number, envelopeCents: number): boolean {
  return Math.abs(totalCents) * 20 > envelopeCents
}

/**
 * Days from today to the end of the month, today included: the whole month when it is still ahead,
 * 0 when it is over. `today` is 'YYYY-MM-DD'.
 */
export function daysLeftInMonth(month: Month, today: string): number {
  const days = daysInMonth(month)
  const current = today.slice(0, 7)
  const selected = month.slice(0, 7)
  if (selected > current) return days
  if (selected < current) return 0
  return days - Number(today.slice(8, 10)) + 1
}

// Month-end cash projection of the checking account (ADR-025). Pure: everything comes from the
// arguments; computed on every render, never stored.
//
//   projected = checking balance now
//             + income not yet in checking: owner's salary not yet paid, personal income not yet
//               received, and max(0, planned net profit − distributed this month) (ADR-031)
//             − outflows not yet paid (fixed, other outflows, contributions, card statements due)
//             − daily envelope remaining (never below 0)
//             − planned savings not yet transferred (never below 0)
//
// Only what lands in or leaves checking counts (checkingIncome / checkingOutflow): business
// revenue and costs other than the owner's salary stay out (ADR-007); personal income is in
// (ADR-016), unlike the economic balance.

import { checkingIncome, checkingOutflow } from './balances.ts'
import { netProfit } from './business.ts'
import type { MonthItem } from './recurrence.ts'

export type ProjectionItem = Pick<MonthItem, 'kind' | 'amountCents' | 'status' | 'isOwnerSalary'>

export type ProjectionInput = {
  checkingBalanceCents: number
  /** The month's items, as buildMonth returns them. */
  items: readonly ProjectionItem[]
  /** Positive cents distributed from the business account to checking in the month (ADR-031). */
  profitDistributedCents: number
  /** What is left to pay on the card statements due in the month. */
  cardsRemainingCents: number
  envelopeCents: number
  dailySpentCents: number
  savingsPlannedCents: number
  savingsTransferredCents: number
}

export type Projection = {
  checkingBalanceCents: number
  /** Positive cents still to come in. */
  toReceiveCents: number
  /** Positive cents still to go out (plan items and card statements). */
  toPayCents: number
  /** Positive cents of the envelope still unspent; 0 when it is already spent. */
  dailyRemainingCents: number
  /** Positive cents of planned savings still to transfer. */
  savingsToTransferCents: number
  projectedCents: number
  /** What will be missing when the projection is negative ("Vai faltar"); 0 otherwise. */
  shortfallCents: number
}

export function projectMonthEnd(input: ProjectionInput): Projection {
  const pending = input.items.filter((item) => item.status === 'pending')
  const profitToReceive = Math.max(netProfit(input.items) - input.profitDistributedCents, 0)
  const toReceiveCents = pending.reduce((total, item) => total + checkingIncome(item), 0) + profitToReceive
  const toPayCents =
    pending.reduce((total, item) => total + checkingOutflow(item), 0) + Math.max(input.cardsRemainingCents, 0)
  const dailyRemainingCents = Math.max(input.envelopeCents - input.dailySpentCents, 0)
  const savingsToTransferCents = Math.max(input.savingsPlannedCents - input.savingsTransferredCents, 0)
  const projectedCents =
    input.checkingBalanceCents + toReceiveCents - toPayCents - dailyRemainingCents - savingsToTransferCents
  return {
    checkingBalanceCents: input.checkingBalanceCents,
    toReceiveCents,
    toPayCents,
    dailyRemainingCents,
    savingsToTransferCents,
    projectedCents,
    shortfallCents: Math.max(-projectedCents, 0),
  }
}

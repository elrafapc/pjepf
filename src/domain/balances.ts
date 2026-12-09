// Account balances and the plan → checking link (ADR-007, ADR-009, ADR-016, ADR-017).
// Pure: everything comes from the arguments. Nothing here is stored; balances are always
// opening balance + the account's transactions (signed: + in, − out).

import type { ItemKind } from './recurrence.ts'

export type SignedAmount = { amountCents: number }
export type AccountMovement = SignedAmount & { accountId: string }
export type BalanceAccount = { id: string; openingBalanceCents: number }

/** Opening balance + every transaction of the account. */
export function balance(openingBalanceCents: number, transactions: readonly SignedAmount[]): number {
  return transactions.reduce((total, transaction) => total + transaction.amountCents, openingBalanceCents)
}

/** Balance of each account; transactions of accounts not listed are ignored. */
export function balancesByAccount(
  accounts: readonly BalanceAccount[],
  transactions: readonly AccountMovement[],
): Map<string, number> {
  const balances = new Map(accounts.map((account) => [account.id, account.openingBalanceCents]))
  for (const transaction of transactions) {
    const current = balances.get(transaction.accountId)
    if (current !== undefined) balances.set(transaction.accountId, current + transaction.amountCents)
  }
  return balances
}

export type GoalProgress = {
  /** balance / goal, not capped (1.2 = 120%). Never below 0. */
  ratio: number
  /** Whole percent, rounded down, so 99.9% never shows as reached. */
  percent: number
  reached: boolean
  /** What is still missing to reach the goal; 0 once reached. */
  missingCents: number
}

/** Savings-box goal progress; null when the box has no goal. */
export function goalProgress(balanceCents: number, goalCents: number | null): GoalProgress | null {
  if (goalCents === null || goalCents <= 0) return null
  const ratio = Math.max(balanceCents, 0) / goalCents
  return {
    ratio,
    percent: Math.floor(ratio * 100),
    reached: balanceCents >= goalCents,
    missingCents: Math.max(goalCents - balanceCents, 0),
  }
}

/**
 * Reconciliation (ADR-009): the adjustment that makes the recorded balance match the real one.
 * Positive = money appeared that was never logged; negative = spending that was never logged.
 * 0 = nothing to adjust.
 */
export function reconciliationAdjustment(recordedCents: number, realCents: number): number {
  return realCents - recordedCents
}

export type PlanItem = { kind: ItemKind; isOwnerSalary: boolean; amountCents: number }

/**
 * Cents that enter the checking account when a month item is marked received, or 0 when the
 * item does not touch it. The owner's salary (a business cost) and personal income do;
 * other business revenue and costs stay inside the business, which is not an account (ADR-007).
 * Profit distribution is not an item: see src/data/profitDistribution.ts.
 */
export function checkingIncome(item: PlanItem): number {
  const enters = item.kind === 'personal_income' || (item.kind === 'business_cost' && item.isOwnerSalary)
  return enters ? item.amountCents : 0
}

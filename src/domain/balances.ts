// Account balances and the plan → accounts link (ADR-007, ADR-009, ADR-016, ADR-017, ADR-031).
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
 * other business revenue and costs move the business account only (planMovement, ADR-031).
 * Profit distributions are not items: see src/data/profitDistribution.ts.
 */
export function checkingIncome(item: PlanItem): number {
  const enters = item.kind === 'personal_income' || (item.kind === 'business_cost' && item.isOwnerSalary)
  return enters ? item.amountCents : 0
}

/**
 * Cents that leave the checking account when a month item is marked paid, or 0 when the item
 * does not touch it: fixed expenses and other outflows do (ADR-018).
 */
export function checkingOutflow(item: PlanItem): number {
  return item.kind === 'fixed' || item.kind === 'other_outflow' ? item.amountCents : 0
}

/** Signed effect on checking of marking the item done: + income, − outflow, 0 = none. */
export function checkingMovement(item: PlanItem): number {
  return checkingIncome(item) - checkingOutflow(item)
}

/** Signed cents a month item moves in each account when marked done (+ in, − out; 0 = untouched). */
export type PlanMovement = { checking: number; business: number }

/**
 * What marking a month item done moves (ADR-017, ADR-018, ADR-031):
 * - business revenue received: + business account (income)
 * - business cost paid: − business account (expense)
 * - owner's salary paid: − business, + checking (a transfer)
 * - personal income received: + checking (income)
 * - fixed expense or other outflow paid: − checking (expense)
 */
export function planMovement(item: PlanItem): PlanMovement {
  const amount = item.amountCents
  switch (item.kind) {
    case 'business_revenue':
      return { checking: 0, business: amount }
    case 'business_cost':
      return item.isOwnerSalary ? { checking: amount, business: -amount } : { checking: 0, business: -amount }
    default:
      return { checking: checkingMovement(item), business: 0 }
  }
}

export type TransactionOrigin = 'manual' | 'plan' | 'purchase' | 'other'

/**
 * Where a transaction came from, which decides whether a statement may edit it:
 * - plan: created by marking a month item done (it carries the month entry), or the profit
 *   distribution (the only income without one, ADR-017); edited from the Mês screen only
 * - purchase: one installment of a card purchase; edited or deleted as a whole purchase (ADR-022)
 * - manual: a daily expense ("+ Gasto"), a reconciliation adjustment (account or card) or a
 *   pre-loaded card statement; editable and deletable one by one
 * - other: transfers, yields and withdrawals, which move two accounts or belong to a savings box
 */
export function transactionOrigin(transaction: {
  type: string
  monthEntryId: string | null
  purchaseGroup?: string | null
}): TransactionOrigin {
  if (transaction.monthEntryId !== null || transaction.type === 'income') return 'plan'
  if (transaction.purchaseGroup) return 'purchase'
  if (['expense', 'adjustment', 'preloaded_statement'].includes(transaction.type)) return 'manual'
  return 'other'
}

/** What the account held at the end of `date` ('YYYY-MM-DD'): the opening balance and everything up to it. */
export function balanceOn(
  openingBalanceCents: number,
  transactions: readonly { date: string; amountCents: number }[],
  date: string,
): number {
  return balance(
    openingBalanceCents,
    transactions.filter((transaction) => transaction.date <= date),
  )
}

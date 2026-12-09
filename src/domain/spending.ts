// What counts as spending in category totals (ADR-008, ADR-022). Pure.
//
// Spending = a categorized expense: a daily expense out of checking (ADR-020) or a card purchase
// installment. Paying a card statement is a transfer checking → card, so it lowers checking but is
// never spending: the purchases on the statement already counted (no double counting).

export type SpendingTransaction = {
  type: string
  categoryId: string | null
  /** Signed cents (expenses are negative). */
  amountCents: number
}

export function isCategorySpending(transaction: SpendingTransaction): boolean {
  return transaction.type === 'expense' && transaction.categoryId !== null
}

/** Positive cents spent per category; the caller picks the transactions (month, accounts). */
export function spendingByCategory(transactions: readonly SpendingTransaction[]): Map<string, number> {
  const totals = new Map<string, number>()
  for (const transaction of transactions) {
    if (!isCategorySpending(transaction) || transaction.categoryId === null) continue
    totals.set(transaction.categoryId, (totals.get(transaction.categoryId) ?? 0) - transaction.amountCents)
  }
  return totals
}

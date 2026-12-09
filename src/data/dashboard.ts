// Everything Início reads (T17, T17b). It only combines the readers Mês and Contas use, so every number
// on Início is the same one those screens show.

import { balancesByAccount } from '../domain/balances.ts'
import { addMonths, type Month } from '../domain/month.ts'
import type { MonthItem } from '../domain/recurrence.ts'
import { listAccounts, type Account } from './accounts.ts'
import { getBudgetMonth, type BudgetMonth } from './budget.ts'
import { isCard, listStatementTransactions } from './cards.ts'
import { listCategories, type Category } from './categories.ts'
import { isMonthClosed } from './monthClose.ts'
import { getMonth } from './monthEntries.ts'
import { getBusinessMonth, type BusinessMonth } from './profitDistribution.ts'
import { listMovements, listTransactions, type Transaction } from './transactions.ts'

export type DashboardData = {
  items: MonthItem[]
  business: BusinessMonth
  budgetMonth: BudgetMonth
  /** Active accounts of the household. */
  accounts: Account[]
  /** Balance now, by account id. */
  balances: Map<string, number>
  /** Transactions dated in the month, every account. */
  monthTransactions: Transaction[]
  /** Transactions on the card statements due in the month. */
  statementTransactions: Transaction[]
  /** Every transaction of the active cards (current and upcoming statements). */
  cardTransactions: Transaction[]
  /** Checking transactions dated from the month's first day on, to rebuild its daily balance. */
  checkingSinceMonth: Transaction[]
  /** Every category, archived ones included: past spending keeps its name. */
  categories: Category[]
  /** The month was closed (ADR-032). */
  closed: boolean
}

export async function getDashboard(month: Month): Promise<DashboardData> {
  const [items, business, budgetMonth, accounts, movements, monthTransactions, statementTransactions, closed, categories] =
    await Promise.all([
      getMonth(month),
      getBusinessMonth(month),
      getBudgetMonth(month),
      listAccounts(),
      listMovements(),
      listTransactions({ from: month, before: addMonths(month, 1) }),
      listStatementTransactions(month),
      isMonthClosed(month),
      listCategories({ includeArchived: true }),
    ])
  const checking = accounts.find((account) => account.type === 'checking')
  const [cardTransactions, checkingSinceMonth] = await Promise.all([
    Promise.all(accounts.filter(isCard).map((card) => listTransactions({ accountId: card.id }))),
    checking ? listTransactions({ accountId: checking.id, from: month }) : Promise.resolve([]),
  ])
  return {
    items,
    business,
    budgetMonth,
    accounts,
    balances: balancesByAccount(accounts, movements),
    monthTransactions,
    statementTransactions,
    cardTransactions: cardTransactions.flat(),
    checkingSinceMonth,
    categories,
    closed,
  }
}

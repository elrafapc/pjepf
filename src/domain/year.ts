// Relatórios → Ano (T18, ADR-058). Pure: the whole year is built in memory from rows read once, with
// the same rules every month screen uses (buildMonth, buildBudget, cardsDue, savingsTransferred,
// statementSummary, rankCategories). Nothing here is stored and no rule is new.
//
// For each month:
//   income    = personal income of the month's lines (ADR-031, ADR-050), as Mês → Entradas
//   spending  = what the plan's groups (savings left out) hold: items by their month amount, cards by
//               the statements due in the month, Dia a dia by what was spent (its envelope while the
//               month has not started)
//   saved     = deposits into savings boxes (their plan value while the month has not started)
//   leftover  = income − spending − saved
// Statement payments, transfers, adjustments, yields and business costs are never spending.

import { activeGroups, cardsDue, buildBudget, savingsTransferred, shareOf, type BudgetGroup, type MonthValue } from './budget.ts'
import { accountColor, type AccountColor } from './accountColor.ts'
import { hasMonthData } from './dashboard.ts'
import { dailySpending, isDailySpending, type DailyTransaction } from './daily.ts'
import { statementSummary } from './installments.ts'
import { addMonths, compareMonths, monthOf, type Month } from './month.ts'
import { roundHalfUp } from './money.ts'
import type { IncomeProfile } from './onboarding.ts'
import { businessCosts, businessRevenue, netProfit, personalIncome } from './business.ts'
import { hidesBusinessMonth, isBusinessKind } from './profile.ts'
import {
  buildMonth,
  type MonthEntryInput,
  type PaidAmounts,
  type RecurringAmountInput,
  type RecurringItemInput,
} from './recurrence.ts'
import { rankCategories, type CategorySlice } from './reports.ts'
import { spendingByCategory } from './spending.ts'

export type YearAccount = {
  id: string
  type: 'checking' | 'savings' | 'card' | 'business'
  name: string
  color?: AccountColor | null
}

export type YearTransaction = DailyTransaction & {
  id: string
  invoiceMonth: Month | null
}

export type YearInput = {
  year: number
  /** 'YYYY-MM-DD', local. */
  today: string
  /** The household's first month with data; null = none yet. */
  startMonth: Month | null
  profile: IncomeProfile | null
  groups: readonly BudgetGroup[]
  /** The months' own budget values, from the whole year. */
  monthValues: readonly { month: Month; value: MonthValue }[]
  items: readonly RecurringItemInput[]
  amounts: readonly RecurringAmountInput[]
  entries: readonly MonthEntryInput[]
  /** Every transaction dated in the year or on a statement due in it. */
  transactions: readonly YearTransaction[]
  /** Every account, archived ones included (a closed card keeps its statements). */
  accounts: readonly YearAccount[]
  categories: readonly { id: string; name: string }[]
  neverGrouped?: ReadonlySet<string>
}

/** empty = before the household's first month; actual = up to the current month; forecast = after it ("previsto"). */
export type MonthState = 'empty' | 'actual' | 'forecast'

export type YearMonth = {
  month: Month
  state: MonthState
  incomeCents: number
  spendingCents: number
  /** Spending of each non-savings group, by group id. */
  byGroup: Record<string, number>
  savedCents: number
  /** income − spending − saved. */
  leftoverCents: number
}

export type YearGroup = { id: string; name: string; kind: BudgetGroup['kind'] }

export type YearCard = {
  id: string
  name: string
  color: AccountColor
  /** What each month's statement charges (never below 0); null = nothing recorded on it. */
  months: (number | null)[]
  totalCents: number
}

export type YearBusiness = {
  months: { revenueCents: number; costsCents: number; profitCents: number }[]
  revenueCents: number
  costsCents: number
  profitCents: number
}

export type YearSummary = {
  incomeCents: number
  spendingCents: number
  savedCents: number
  /** Net of yields and negative adjustments on the savings boxes; never part of income or saved. */
  yieldCents: number
  /** Leftover of the counted months. */
  leftoverCents: number
  /** Spending of each group over the counted months, by group id. */
  byGroup: Record<string, number>
  /** Spending ÷ the months counted; null without months. */
  averageSpendingCents: number | null
  /** saved ÷ income in basis points (one decimal); null without income. */
  savingsRateShare: number | null
  /** Months counted (from the household's first month on). */
  monthsCounted: number
  /** Some counted month is after the current one, so the sums mix plan values with what happened. */
  includesForecast: boolean
}

export type YearReport = {
  year: number
  /** The years the selector allows. */
  years: { first: number; last: number }
  months: YearMonth[]
  groups: YearGroup[]
  summary: YearSummary
  categories: CategorySlice[]
  /** Names of the categories in `categories`, archived ones included. */
  categoryNames: Record<string, string>
  cards: YearCard[]
  /** Only for a household with a CNPJ (income profile cnpj or both). */
  business: YearBusiness | null
}

export function monthsOfYear(year: number): Month[] {
  const first: Month = `${String(year).padStart(4, '0')}-01-01`
  return Array.from({ length: 12 }, (_, index) => addMonths(first, index))
}

/**
 * The years the selector offers: from the first with data to the next one (committed installments and
 * the plan already reach it). No data yet: just the current year.
 */
export function selectableYears(startMonth: Month | null, today: string): { first: number; last: number } {
  const current = Number(monthOf(today).slice(0, 4))
  const first = startMonth === null ? current : Math.min(Number(startMonth.slice(0, 4)), current)
  return { first, last: current + 1 }
}

export function buildYear(input: YearInput): YearReport {
  const { year, today, profile } = input
  const months = monthsOfYear(year)
  const currentMonth = monthOf(today)
  const groups = activeGroups(input.groups).filter((group) => group.kind !== 'savings')
  const checkingId = input.accounts.find((account) => account.type === 'checking')?.id ?? null
  const businessId = input.accounts.find((account) => account.type === 'business')?.id ?? null
  const savingsIds = input.accounts.filter((account) => account.type === 'savings').map((account) => account.id)
  const cards = input.accounts.filter((account) => account.type === 'card')
  const cardIds = cards.map((card) => card.id)

  // A paid line shows what its transaction moved (ADR-026), found in the rows already read.
  const amountById = new Map(input.transactions.map((transaction) => [transaction.id, transaction.amountCents]))
  const paidAmounts: PaidAmounts = new Map(
    input.entries.flatMap((entry) => {
      const cents = entry.status === 'done' && entry.transaction_id ? amountById.get(entry.transaction_id) : undefined
      return cents === undefined ? [] : [[entry.transaction_id!, cents] as const]
    }),
  )

  const rows: YearMonth[] = []
  const businessMonths: YearBusiness['months'] = []
  for (const month of months) {
    const state: MonthState = !hasMonthData(month, input.startMonth, today)
      ? 'empty'
      : compareMonths(month, currentMonth) > 0
        ? 'forecast'
        : 'actual'
    if (state === 'empty') {
      rows.push({ month, state, incomeCents: 0, spendingCents: 0, byGroup: {}, savedCents: 0, leftoverCents: 0 })
      businessMonths.push({ revenueCents: 0, costsCents: 0, profitCents: 0 })
      continue
    }

    // A salary-only household leaves the CNPJ out, unless money moved through the Conta PJ (ADR-051).
    const moved = input.transactions.some(
      (t) => t.accountId === businessId && t.type !== 'adjustment' && t.competenceMonth === month,
    )
    const businessHidden = hidesBusinessMonth(profile, moved)
    const lines = buildMonth(
      month,
      businessHidden ? input.items.filter((item) => !isBusinessKind(item.kind)) : input.items,
      input.amounts,
      businessHidden ? input.entries.filter((entry) => !isBusinessKind(entry.kind)) : input.entries,
      paidAmounts,
    )
    const budget = buildBudget({
      groups: input.groups,
      monthValues: input.monthValues.filter((entry) => entry.month === month).map((entry) => entry.value),
      items: lines,
      dailySpentCents: checkingId ? dailySpending(input.transactions, month, checkingId) : 0,
      cards: cardsDue(input.transactions, cardIds, month),
      savingsTransferredCents: savingsTransferred(input.transactions, savingsIds, month),
    })

    const byGroup: Record<string, number> = {}
    let spendingCents = 0
    let savedCents = 0
    for (const row of budget.rows) {
      // Items and statements count in full; Dia a dia counts what was spent once the month started.
      const cents = row.group.kind === 'daily' && state === 'actual' ? row.paidCents : row.plannedCents
      if (row.group.kind === 'savings') {
        savedCents = state === 'actual' ? row.paidCents : row.plannedCents
        continue
      }
      byGroup[row.group.id] = cents
      spendingCents += cents
    }
    const incomeCents = personalIncome(lines)
    rows.push({
      month,
      state,
      incomeCents,
      spendingCents,
      byGroup,
      savedCents,
      leftoverCents: incomeCents - spendingCents - savedCents,
    })
    businessMonths.push({
      revenueCents: businessRevenue(lines),
      costsCents: businessCosts(lines),
      profitCents: netProfit(lines),
    })
  }

  const counted = rows.filter((row) => row.state !== 'empty')
  const sum = (pick: (row: YearMonth) => number) => counted.reduce((total, row) => total + pick(row), 0)
  const incomeCents = sum((row) => row.incomeCents)
  const spendingCents = sum((row) => row.spendingCents)
  const savedCents = sum((row) => row.savedCents)
  const countedMonths = new Set(counted.map((row) => row.month))
  const yieldCents = input.transactions
    .filter((t) => t.type === 'yield' && savingsIds.includes(t.accountId) && countedMonths.has(t.competenceMonth))
    .reduce((total, t) => total + t.amountCents, 0)

  const recorded = (card: YearAccount) =>
    months.map((month) => {
      const summary = statementSummary(
        input.transactions.filter((t) => t.accountId === card.id),
        month,
      )
      return summary.recorded ? Math.max(summary.totalCents, 0) : null
    })
  const yearCards = cards
    .map((card): YearCard => {
      const values = recorded(card)
      return {
        id: card.id,
        name: card.name,
        color: accountColor(card, 'card'),
        months: values,
        totalCents: values.reduce<number>((total, cents) => total + (cents ?? 0), 0),
      }
    })
    // A card with nothing in the year is left out; the ones still in use stay.
    .filter((card) => card.months.some((cents) => cents !== null))

  const inYear = new Set(months)
  const categoryTotals = spendingByCategory([
    ...(checkingId === null
      ? []
      : input.transactions.filter((t) => inYear.has(t.competenceMonth) && isDailySpending(t, checkingId))),
    ...input.transactions.filter((t) => t.invoiceMonth !== null && inYear.has(t.invoiceMonth) && cardIds.includes(t.accountId)),
  ])

  return {
    year,
    years: selectableYears(input.startMonth, today),
    months: rows,
    groups: groups.map((group) => ({ id: group.id, name: group.name, kind: group.kind })),
    summary: {
      incomeCents,
      spendingCents,
      savedCents,
      yieldCents,
      leftoverCents: sum((row) => row.leftoverCents),
      byGroup: Object.fromEntries(
        groups.map((group) => [group.id, sum((row) => row.byGroup[group.id] ?? 0)] as const),
      ),
      averageSpendingCents: counted.length === 0 ? null : roundHalfUp(spendingCents / counted.length),
      savingsRateShare: incomeCents > 0 ? shareOf(savedCents, incomeCents) : null,
      monthsCounted: counted.length,
      includesForecast: counted.some((row) => row.state === 'forecast'),
    },
    categories: rankCategories(categoryTotals, input.neverGrouped),
    categoryNames: Object.fromEntries(input.categories.map((category) => [category.id, category.name] as const)),
    cards: yearCards,
    business:
      profile === 'cnpj' || profile === 'both'
        ? {
            months: businessMonths,
            revenueCents: businessMonths.reduce((total, m, i) => total + (rows[i]!.state === 'empty' ? 0 : m.revenueCents), 0),
            costsCents: businessMonths.reduce((total, m, i) => total + (rows[i]!.state === 'empty' ? 0 : m.costsCents), 0),
            profitCents: businessMonths.reduce((total, m, i) => total + (rows[i]!.state === 'empty' ? 0 : m.profitCents), 0),
          }
        : null,
  }
}

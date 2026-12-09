// Budget of a month with the household's own groups (ADR-030, on top of ADR-027). Pure:
// everything comes from the arguments.
//
//   base           = planned personal income (owner's salary + net profit, src/domain/business.ts)
//   value          = the month's own value for the group, else the group's default:
//                    a percent of the base (basis points, one decimal) or an amount (cents)
//   allocated      = the amount, or percent × base rounded half up (0 when the base is not positive)
//   planned / paid per group kind:
//     items        outflow items of the group (itemGroupId): all / marked paid
//     cards        statements due in the month (ADR-008): total / payments made
//     daily        its own allocation, which is the month's envelope / daily spending (ADR-020)
//     savings      its allocation (a target, never filled on its own) / deposits into savings boxes
//   leftover       = allocated − planned (negative = short, the group shows an alert)
//   sem destino    = base − Σ allocated (shown when positive)
//   economic balance = personal income − Σ planned
//
// A month is complete when Σ allocated equals the base to the cent ("100,0%").

import { personalIncome } from './business.ts'
import { statementSummary, type CardTransaction } from './installments.ts'
import { roundHalfUp } from './money.ts'
import { compareMonths, type Month } from './month.ts'
import { isOutflow } from './outflows.ts'
import { FULL_PERCENT, percentOf } from './percent.ts'
import type { ItemKind, MonthItem } from './recurrence.ts'

export type BudgetGroupKind = 'cards' | 'daily' | 'savings' | 'items'
export type BudgetValueType = 'percent' | 'amount'
/** Basis points (percent, multiples of 10 when typed) or cents (amount). */
export type BudgetValue = { type: BudgetValueType; value: number }

export type BudgetGroup = {
  id: string
  name: string
  kind: BudgetGroupKind
  defaultValue: BudgetValue
  sort: number
  /** Items groups only; archived groups are left out of every month. */
  archived: boolean
}

/** A month's own value for a group. */
export type MonthValue = { groupId: string; value: BudgetValue }

/** Basis points in one tenth of a percent: percents are typed and shown with one decimal. */
export const TENTH = 10

/** Kinds every household has exactly once; they can't be archived. */
export function isBuiltInKind(kind: BudgetGroupKind): boolean {
  return kind !== 'items'
}

/** Groups in display order, archived ones left out. */
export function activeGroups(groups: readonly BudgetGroup[]): BudgetGroup[] {
  return groups.filter((group) => !group.archived).sort((a, b) => a.sort - b.sort)
}

/** What a value allocates against the base. */
export function allocatedCents(value: BudgetValue, baseCents: number): number {
  return value.type === 'amount' ? value.value : percentOf(baseCents, value.value)
}

/** Share of the base in basis points, rounded half up to one decimal (a multiple of 10); 0 when the base is not positive. */
export function shareOf(cents: number, baseCents: number): number {
  if (baseCents <= 0) return 0
  return roundHalfUp((cents * FULL_PERCENT) / baseCents / TENTH) * TENTH
}

/** The value as basis points of the base: its percent, or the share its amount takes. */
export function valueShare(value: BudgetValue, baseCents: number): number {
  return value.type === 'percent' ? value.value : shareOf(value.value, baseCents)
}

/** "30,6" → 3060, "30" → 3000, "12.5%" → 1250. Null when not 0–100 with at most one decimal. */
export function parseTenthPercent(input: string): number | null {
  const match = /^(\d{1,3})(?:[,.](\d)?)?\s*%?$/.exec(input.trim())
  if (!match) return null
  const basisPoints = Number(match[1]) * 100 + Number(match[2] ?? '0') * TENTH
  return basisPoints <= FULL_PERCENT ? basisPoints : null
}

/** 3060 → "30,6" (one decimal, pt-BR). */
export function tenthNumber(basisPoints: number): string {
  const tenths = roundHalfUp(basisPoints / TENTH)
  const sign = tenths < 0 ? '−' : ''
  const abs = Math.abs(tenths)
  return `${sign}${Math.trunc(abs / 10)},${abs % 10}`
}

/** 3060 → "30,6%". */
export function formatShare(basisPoints: number): string {
  return `${tenthNumber(basisPoints)}%`
}

/**
 * Share of the base that the allocations take, for the total line. Exactly 100,0% only when they
 * add up to the base to the cent; an off total that would round to 100,0% shows 99,9% or 100,1%.
 */
export function totalShare(totalAllocatedCents: number, baseCents: number): number {
  if (baseCents <= 0) return 0
  const share = shareOf(totalAllocatedCents, baseCents)
  if (share !== FULL_PERCENT || totalAllocatedCents === baseCents) return share
  return totalAllocatedCents < baseCents ? FULL_PERCENT - TENTH : FULL_PERCENT + TENTH
}

/**
 * The group an outflow kind lands in when it names none (or names an archived one): fixed → the
 * first items group (Fixos); other outflows → the items group named "Outros", else the last one.
 */
export function defaultItemGroupId(kind: ItemKind, groups: readonly BudgetGroup[]): string | null {
  const items = activeGroups(groups).filter((group) => group.kind === 'items')
  if (items.length === 0) return null
  if (kind === 'fixed') return items[0]!.id
  return (items.find((group) => group.name.trim().toLowerCase() === 'outros') ?? items[items.length - 1]!).id
}

/** An outflow's group: its own when it is an active items group, else the kind's default. */
export function itemGroupId(
  item: Pick<MonthItem, 'kind' | 'budgetGroupId'>,
  groups: readonly BudgetGroup[],
): string | null {
  const own = groups.find((group) => group.id === item.budgetGroupId)
  if (own && !own.archived && own.kind === 'items') return own.id
  return defaultItemGroupId(item.kind, groups)
}

export type CardsDue = {
  /** What the statements due in the month charge. */
  totalCents: number
  /** Payments made against them. */
  paidCents: number
  /** What is still to pay on them (never below 0 per statement). */
  remainingCents: number
}

/** Statements due in the month across the given cards (ADR-008); other accounts and statements are ignored. */
export function cardsDue(
  transactions: readonly (CardTransaction & { accountId: string })[],
  cardIds: readonly string[],
  month: Month,
): CardsDue {
  const due: CardsDue = { totalCents: 0, paidCents: 0, remainingCents: 0 }
  for (const cardId of cardIds) {
    const summary = statementSummary(
      transactions.filter((transaction) => transaction.accountId === cardId),
      month,
    )
    due.totalCents += Math.max(summary.totalCents, 0)
    due.paidCents += summary.paidCents
    due.remainingCents += summary.remainingCents
  }
  return due
}

export type SavingsTransaction = { accountId: string; type: string; amountCents: number; competenceMonth: Month }

/**
 * Cents moved into savings boxes in the month: the savings leg of a deposit (a positive transfer
 * on a savings box). Yields and withdrawals do not count.
 */
export function savingsTransferred(
  transactions: readonly SavingsTransaction[],
  savingsAccountIds: readonly string[],
  month: Month,
): number {
  return transactions.reduce(
    (total, transaction) =>
      savingsAccountIds.includes(transaction.accountId) &&
      transaction.type === 'transfer' &&
      transaction.amountCents > 0 &&
      compareMonths(transaction.competenceMonth, month) === 0
        ? total + transaction.amountCents
        : total,
    0,
  )
}

export type BudgetItem = Pick<MonthItem, 'kind' | 'amountCents' | 'status' | 'isOwnerSalary' | 'budgetGroupId'>

export type BudgetInput = {
  /** The household's groups (archived ones are ignored). */
  groups: readonly BudgetGroup[]
  /** The month's own values; groups without one follow their default. */
  monthValues: readonly MonthValue[]
  /** The month's items, as buildMonth returns them. */
  items: readonly BudgetItem[]
  dailySpentCents: number
  cards: Pick<CardsDue, 'totalCents' | 'paidCents'>
  savingsTransferredCents: number
}

export type BudgetRow = {
  group: BudgetGroup
  /** The month's value (own or default). */
  value: BudgetValue
  /** The month has its own value for the group. */
  own: boolean
  allocatedCents: number
  /** What the default would allocate this month. */
  defaultAllocatedCents: number
  /** allocated as a share of the base (basis points, one decimal). */
  share: number
  plannedCents: number
  paidCents: number
  /** allocated − planned; negative = short. */
  leftoverCents: number
  /** planned > allocated. */
  over: boolean
  /** The month allocates something other than the default would. */
  differsFromDefault: boolean
  /** Savings only: allocated below the default ("Abaixo da meta"). */
  belowTarget: boolean
}

export type Budget = {
  /** Planned personal income. */
  baseCents: number
  /** Active groups in display order. */
  rows: BudgetRow[]
  totalAllocatedCents: number
  /** Share for the total line (see totalShare). */
  totalShare: number
  /** base − Σ allocated: positive = "sem destino", negative = more than the base. */
  unallocatedCents: number
  /** Σ allocated = base, to the cent. */
  complete: boolean
  totalPlannedCents: number
  /** Personal income − total planned. */
  economicBalanceCents: number
  /** The Dia a dia group's allocation: the month's envelope (0 without the group). */
  envelopeCents: number
  /** The month has its own value for some group. */
  hasOwnValues: boolean
}

export function buildBudget(input: BudgetInput): Budget {
  const baseCents = personalIncome(input.items)
  const groups = activeGroups(input.groups)
  const own = new Map(input.monthValues.map((entry) => [entry.groupId, entry.value]))

  const itemTotals = new Map<string, { planned: number; paid: number }>()
  for (const item of input.items) {
    if (!isOutflow(item)) continue
    const groupId = itemGroupId(item, input.groups)
    if (groupId === null) continue
    const totals = itemTotals.get(groupId) ?? { planned: 0, paid: 0 }
    totals.planned += item.amountCents
    if (item.status === 'done') totals.paid += item.amountCents
    itemTotals.set(groupId, totals)
  }

  const rows = groups.map((group): BudgetRow => {
    const ownValue = own.get(group.id)
    const value = ownValue ?? group.defaultValue
    const allocated = allocatedCents(value, baseCents)
    const defaultAllocated = allocatedCents(group.defaultValue, baseCents)
    let planned: number
    let paid: number
    switch (group.kind) {
      case 'cards':
        planned = input.cards.totalCents
        paid = input.cards.paidCents
        break
      case 'daily':
        planned = allocated
        paid = input.dailySpentCents
        break
      case 'savings':
        planned = allocated
        paid = input.savingsTransferredCents
        break
      default: {
        const totals = itemTotals.get(group.id) ?? { planned: 0, paid: 0 }
        planned = totals.planned
        paid = totals.paid
      }
    }
    return {
      group,
      value,
      own: ownValue !== undefined,
      allocatedCents: allocated,
      defaultAllocatedCents: defaultAllocated,
      share: value.type === 'percent' ? value.value : shareOf(allocated, baseCents),
      plannedCents: planned,
      paidCents: paid,
      leftoverCents: allocated - planned,
      over: planned > allocated,
      differsFromDefault: allocated !== defaultAllocated,
      belowTarget: group.kind === 'savings' && allocated < defaultAllocated,
    }
  })

  const totalAllocatedCents = rows.reduce((total, row) => total + row.allocatedCents, 0)
  const totalPlannedCents = rows.reduce((total, row) => total + row.plannedCents, 0)
  return {
    baseCents,
    rows,
    totalAllocatedCents,
    totalShare: totalShare(totalAllocatedCents, baseCents),
    unallocatedCents: baseCents - totalAllocatedCents,
    complete: baseCents > 0 && totalAllocatedCents === baseCents,
    totalPlannedCents,
    economicBalanceCents: baseCents - totalPlannedCents,
    envelopeCents: rows.find((row) => row.group.kind === 'daily')?.allocatedCents ?? 0,
    hasOwnValues: groups.some((group) => own.has(group.id)),
  }
}

/** Every active group's value in the month, as a list to edit or save. */
export function monthValuesOf(budget: Budget): MonthValue[] {
  return budget.rows.map((row) => ({ groupId: row.group.id, value: row.value }))
}

function withValue(values: readonly MonthValue[], groupId: string, value: BudgetValue): MonthValue[] {
  const found = values.some((entry) => entry.groupId === groupId)
  return found
    ? values.map((entry) => (entry.groupId === groupId ? { groupId, value } : entry))
    : [...values, { groupId, value }]
}

/** "Mandar para a Poupança": the sem destino amount goes to Poupança, as an amount. Unchanged when nothing is left. */
export function sendToSavings(budget: Budget): MonthValue[] {
  const values = monthValuesOf(budget)
  const savings = budget.rows.find((row) => row.group.kind === 'savings')
  if (!savings || budget.unallocatedCents <= 0) return values
  return withValue(values, savings.group.id, {
    type: 'amount',
    value: savings.allocatedCents + budget.unallocatedCents,
  })
}

/**
 * "Cobrir faltas (sai da Poupança)": every short group gets exactly its planned amount, and
 * Poupança gives up the same total (never below 0).
 */
export function coverGaps(budget: Budget): MonthValue[] {
  let values = monthValuesOf(budget)
  let raised = 0
  for (const row of budget.rows) {
    if (!row.over || row.group.kind === 'savings') continue
    raised += row.plannedCents - row.allocatedCents
    values = withValue(values, row.group.id, { type: 'amount', value: row.plannedCents })
  }
  const savings = budget.rows.find((row) => row.group.kind === 'savings')
  if (savings && raised > 0) {
    values = withValue(values, savings.group.id, {
      type: 'amount',
      value: Math.max(savings.allocatedCents - raised, 0),
    })
  }
  return values
}

/** Whether the month has a short group that Poupança could cover. */
export function hasGaps(budget: Budget): boolean {
  return budget.rows.some((row) => row.over && row.group.kind !== 'savings')
}

export type PlannedGap = {
  /** What planned takes of the base (basis points, one decimal). */
  plannedShare: number
  /** Percentage points between planned and allocated (basis points, one decimal, never negative). */
  points: number
  /** planned > allocated. */
  short: boolean
}

/** "Previsto pede 32,0% · faltam 1,4 pontos" / "sobram 2,0 pontos". */
export function plannedGap(row: Pick<BudgetRow, 'plannedCents' | 'allocatedCents'>, baseCents: number): PlannedGap {
  return {
    plannedShare: shareOf(row.plannedCents, baseCents),
    points: shareOf(Math.abs(row.plannedCents - row.allocatedCents), baseCents),
    short: row.plannedCents > row.allocatedCents,
  }
}

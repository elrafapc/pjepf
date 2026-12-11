// The first steps and the contextual hints (T16g, ADR-051, ADR-053). Pure: which steps are done, which
// hint a block shows, and where each one leads. "?abrir=…" names the sheet the target screen opens.

import { NO_ANSWERS, suggestPlan, type PlanAmounts } from './onboarding.ts'
import { activeGroups, type BudgetGroup } from './budget.ts'
import type { Month } from './month.ts'

/** What the household already has; every step and hint is derived from it. */
export type SetupFacts = {
  /** The checking account exists and its balance was informed (opening balance or "Conferir saldo"). */
  checkingBalanceSet: boolean
  /** Active cards (a card always has its closing and due days). */
  cardIds: string[]
  /** Any purchase, pre-loaded statement, adjustment or payment on an active card. */
  cardsHaveEntries: boolean
  /** At least one fixed expense typed item by item. */
  hasFixedExpense: boolean
  hasSavingsBox: boolean
  /** At least one "À vista" Dia a dia expense. */
  hasDailyExpense: boolean
}

export type StepId = 'plan' | 'balance' | 'cards' | 'fixed' | 'box' | 'expense' | 'video'

export type Step = { id: StepId; done: boolean }

export type StepOptions = {
  /** The onboarding was skipped, so "Montar meu plano" is one of the steps. */
  planSkipped: boolean
  /** No URL configured = no video step. */
  videoUrl: string
  videoWatched: boolean
}

/** The steps that apply to the household, in order. */
export function firstSteps(facts: SetupFacts, { planSkipped, videoUrl, videoWatched }: StepOptions): Step[] {
  return [
    // Done = no longer skipped, and then it leaves the list.
    ...(planSkipped ? [{ id: 'plan' as const, done: false }] : []),
    { id: 'balance', done: facts.checkingBalanceSet },
    { id: 'cards', done: facts.cardIds.length > 0 },
    { id: 'fixed', done: facts.hasFixedExpense },
    { id: 'box', done: facts.hasSavingsBox },
    { id: 'expense', done: facts.hasDailyExpense },
    ...(videoUrl ? [{ id: 'video' as const, done: videoWatched }] : []),
  ]
}

const monthPath = (month: Month) => `/mes/${month.slice(0, 7)}`

/** Where a step leads; the video is an external link, handled by the screen. */
export function stepTarget(id: Exclude<StepId, 'video'>, month: Month): string {
  switch (id) {
    case 'plan':
      return '/boas-vindas'
    case 'balance':
      return '/contas?abrir=saldo'
    case 'cards':
      return '/contas?abrir=cartao'
    case 'fixed':
      return `${monthPath(month)}?aba=saidas&abrir=fixa`
    case 'box':
      return '/contas?abrir=caixinha'
    case 'expense':
      return '/?abrir=gasto'
  }
}

/** A part of a screen that may carry one hint. */
export type HintBlock = 'checking' | 'cards' | 'savings' | 'expenses' | 'plan'

export type HintId = 'balance' | 'card' | 'statement' | 'box' | 'fixed' | 'plan'

export type HintFacts = Partial<SetupFacts> & {
  /** The plan is still the onboarding's suggestion and the month has no values of its own. */
  planIsSuggestion?: boolean
}

/** The block's hint, at most one; null when nothing is missing (or it is not known). */
export function hintFor(block: HintBlock, facts: HintFacts): HintId | null {
  switch (block) {
    case 'checking':
      return facts.checkingBalanceSet === false ? 'balance' : null
    case 'cards':
      if (facts.cardIds?.length === 0) return 'card'
      return facts.cardsHaveEntries === false ? 'statement' : null
    case 'savings':
      return facts.hasSavingsBox === false ? 'box' : null
    case 'expenses':
      return facts.hasFixedExpense === false ? 'fixed' : null
    case 'plan':
      return facts.planIsSuggestion ? 'plan' : null
  }
}

export function hintTarget(id: HintId, month: Month, facts: HintFacts): string {
  switch (id) {
    case 'balance':
      return stepTarget('balance', month)
    case 'card':
      return stepTarget('cards', month)
    case 'box':
      return stepTarget('box', month)
    case 'fixed':
      return stepTarget('fixed', month)
    case 'statement':
      return `/contas/cartoes/${facts.cardIds?.[0] ?? ''}?abrir=fatura`
    case 'plan':
      return `${monthPath(month)}?aba=plano&abrir=ajustar`
  }
}

/**
 * Whether the household's defaults are exactly what the onboarding suggests when every spending
 * question is answered "Não sei" (50-30-20, in R$). The five amounts add up to the income they
 * were made from, so their sum stands for it, whatever the income is today.
 */
export function isOnboardingSuggestion(groups: readonly BudgetGroup[]): boolean {
  const active = activeGroups(groups)
  if (active.some((group) => group.defaultValue.type !== 'amount' && group.defaultValue.value > 0)) return false
  const total = active.reduce((sum, group) => sum + group.defaultValue.value, 0)
  if (total <= 0) return false
  const { amounts } = suggestPlan(total, NO_ANSWERS)
  const of = (kind: BudgetGroup['kind']) =>
    active.filter((group) => group.kind === kind).reduce((sum, group) => sum + group.defaultValue.value, 0)
  const items = active.filter((group) => group.kind === 'items').map((group) => group.defaultValue.value)
  const expected: Pick<PlanAmounts, 'cards' | 'daily' | 'savings'> = amounts
  return (
    of('cards') === expected.cards &&
    of('daily') === expected.daily &&
    of('savings') === expected.savings &&
    // Fixos holds its 50%; every other items group holds the remainder, which is nothing here.
    items[0] === amounts.fixed &&
    items.slice(1).reduce((sum, value) => sum + value, 0) === amounts.other
  )
}

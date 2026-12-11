// Onboarding (/boas-vindas, ADR-050). Pure: who is sent to it, the personal income the answers
// describe, the plan suggested from them and how it compares with the 50-30-20 rule.
//
//   personal income = salary (clt, both) + revenue − costs (cnpj, both): the app's own rule
//                     (ADR-031), so the plan closes at 100% in Mês → Plano from the first month.
//                     What the owner takes out ("Quanto você tira") becomes the pró-labore and
//                     does not change it.
//   "Não sei" / "Pular" suggestions, by the 50-30-20 rule:
//     fixed    = 50% of income
//     daily    = 30% of income − what goes to the card statement (never below 0)
//     savings  = 20% of income, or whatever is left when less
//   Outros     = income − the other four (never below 0); when they pass the income the plan is
//                "over" and can't be saved until adjusted
// Amounts are plan defaults only: no fixed items are made up from an average.

import { percentOf } from './percent.ts'
import { shareHundredths } from './budget.ts'

export type IncomeProfile = 'clt' | 'cnpj' | 'both'

export const INCOME_PROFILES: readonly IncomeProfile[] = ['clt', 'cnpj', 'both']

/** The 50-30-20 rule, in basis points. */
export const RULE = { fixed: 5000, variable: 3000, savings: 2000 } as const

export type OnboardingStatus = {
  householdId: string
  done: boolean
  /** Done without a plan ("Fazer depois" or no income): Início offers "Montar meu plano". */
  skipped: boolean
  /** The user is the household's first member. Members who joined later never see the onboarding. */
  founder: boolean
  displayName: string | null
}

/** Whether the signed-in user is sent to /boas-vindas: only the founder of a household not set up yet. */
export function needsOnboarding(status: OnboardingStatus | null): boolean {
  return status !== null && !status.done && status.founder
}

/** Whether /boas-vindas may build a plan: not set up yet, or set up without one. */
export function canBuildPlan(status: OnboardingStatus | null): boolean {
  return status !== null && (!status.done || status.skipped)
}

export type IncomeAnswers = {
  profile: IncomeProfile
  /** CLT: net monthly salary. */
  salaryCents: number
  /** CNPJ: average monthly revenue. */
  revenueCents: number
  /** CNPJ: average monthly costs and taxes (optional: 0). */
  costsCents: number
  /** CNPJ: what the owner takes out each month, the pró-labore. */
  withdrawalCents: number
}

const hasSalary = (profile: IncomeProfile) => profile === 'clt' || profile === 'both'
const hasBusiness = (profile: IncomeProfile) => profile === 'cnpj' || profile === 'both'

/** Salary + revenue − costs, counting only the blocks the profile asks for. */
export function personalIncomeOf(answers: IncomeAnswers): number {
  const salary = hasSalary(answers.profile) ? answers.salaryCents : 0
  const business = hasBusiness(answers.profile) ? answers.revenueCents - answers.costsCents : 0
  return salary + business
}

/** "Quanto você tira para você" prefill: what the company keeps after its costs. */
export function suggestedWithdrawal(revenueCents: number, costsCents: number): number {
  return Math.max(revenueCents - costsCents, 0)
}

/** Only the fields the profile uses, so a value typed before changing profile is not saved. */
export function incomeFor(answers: IncomeAnswers): IncomeAnswers {
  return {
    profile: answers.profile,
    salaryCents: hasSalary(answers.profile) ? answers.salaryCents : 0,
    revenueCents: hasBusiness(answers.profile) ? answers.revenueCents : 0,
    costsCents: hasBusiness(answers.profile) ? answers.costsCents : 0,
    withdrawalCents: hasBusiness(answers.profile) ? answers.withdrawalCents : 0,
  }
}

export type SavingsAnswer = { type: 'amount' | 'percent'; value: number }

/** Answers of the spending steps; null = "Não sei" / "Pular" (use the suggestion). */
export type SpendingAnswers = {
  fixedCents: number | null
  dailyCents: number | null
  /** "Quanto vai para a fatura do cartão" (optional; null = nothing). */
  cardsCents: number | null
  savings: SavingsAnswer | null
}

export const NO_ANSWERS: SpendingAnswers = { fixedCents: null, dailyCents: null, cardsCents: null, savings: null }

export type PlanAmounts = { fixed: number; cards: number; daily: number; savings: number; other: number }

export type OnboardingPlan = {
  incomeCents: number
  amounts: PlanAmounts
  /** What fixed + cards + daily + savings pass the income by (0 = the plan closes on it). */
  overCents: number
}

/** Fixed, cards, daily and savings as chosen; Outros takes the remainder. */
export function planFromAmounts(incomeCents: number, chosen: Omit<PlanAmounts, 'other'>): OnboardingPlan {
  const committed = chosen.fixed + chosen.cards + chosen.daily + chosen.savings
  return {
    incomeCents,
    amounts: { ...chosen, other: Math.max(incomeCents - committed, 0) },
    overCents: Math.max(committed - incomeCents, 0),
  }
}

export function savingsCents(answer: SavingsAnswer, incomeCents: number): number {
  return answer.type === 'amount' ? answer.value : percentOf(incomeCents, answer.value)
}

/** The plan from the answers, every unanswered step filled with its suggestion. */
export function suggestPlan(incomeCents: number, answers: SpendingAnswers): OnboardingPlan {
  const fixed = answers.fixedCents ?? suggestedFixed(incomeCents)
  const cards = answers.cardsCents ?? 0
  const daily = answers.dailyCents ?? suggestedDaily(incomeCents, cards)
  const savings =
    answers.savings === null
      ? suggestedSavings(incomeCents, fixed + cards + daily)
      : savingsCents(answers.savings, incomeCents)
  return planFromAmounts(incomeCents, { fixed, cards, daily, savings })
}

/** "Não sei" on fixed expenses: 50% of the income. */
export function suggestedFixed(incomeCents: number): number {
  return percentOf(incomeCents, RULE.fixed)
}

/** "Não sei" on daily spending: 30% of the income, less what goes to the card statement. */
export function suggestedDaily(incomeCents: number, cardsCents: number): number {
  return Math.max(percentOf(incomeCents, RULE.variable) - cardsCents, 0)
}

/** "Não sei" on savings: 20% of the income, or what the other groups leave when less. */
export function suggestedSavings(incomeCents: number, committedCents: number): number {
  return Math.min(percentOf(incomeCents, RULE.savings), Math.max(incomeCents - committedCents, 0))
}

/** Whether "Começar" may save the plan: an income, and the groups don't pass it. */
export function canStart(plan: OnboardingPlan): boolean {
  return plan.incomeCents > 0 && plan.overCents === 0
}

export type RuleCheck = {
  /** Shares of the income in basis points, two decimals. */
  fixedShare: number
  /** Dia a dia + Cartões. */
  variableShare: number
  savingsShare: number
  /** Fixos above 50% of the income. */
  fixedOver: boolean
  /** Poupança below 20% of the income. */
  savingsUnder: boolean
}

/** The plan next to the 50-30-20 rule. */
export function ruleCheck(plan: OnboardingPlan): RuleCheck {
  const { incomeCents: income, amounts } = plan
  return {
    fixedShare: shareHundredths(amounts.fixed, income),
    variableShare: shareHundredths(amounts.daily + amounts.cards, income),
    savingsShare: shareHundredths(amounts.savings, income),
    fixedOver: amounts.fixed * 2 > income,
    savingsUnder: amounts.savings * 5 < income,
  }
}

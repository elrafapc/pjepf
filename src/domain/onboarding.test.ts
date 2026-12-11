import { describe, expect, it } from 'vitest'
import {
  canBuildPlan,
  canStart,
  incomeFor,
  NO_ANSWERS,
  needsOnboarding,
  personalIncomeOf,
  planFromAmounts,
  ruleCheck,
  suggestedWithdrawal,
  suggestPlan,
  type IncomeAnswers,
  type OnboardingStatus,
} from './onboarding.ts'

const status = (over: Partial<OnboardingStatus> = {}): OnboardingStatus => ({
  householdId: 'h1',
  done: false,
  skipped: false,
  founder: true,
  displayName: null,
  ...over,
})

const income = (over: Partial<IncomeAnswers>): IncomeAnswers => ({
  profile: 'clt',
  salaryCents: 0,
  revenueCents: 0,
  costsCents: 0,
  withdrawalCents: 0,
  ...over,
})

describe('needsOnboarding', () => {
  it('sends the founder of a household not set up yet', () => {
    expect(needsOnboarding(status())).toBe(true)
  })

  it('never sends a household already set up, or skipped', () => {
    expect(needsOnboarding(status({ done: true }))).toBe(false)
    expect(needsOnboarding(status({ done: true, skipped: true }))).toBe(false)
  })

  it('never sends a member who joined an existing household', () => {
    expect(needsOnboarding(status({ founder: false }))).toBe(false)
  })

  it('never sends a user without a household (an admin)', () => {
    expect(needsOnboarding(null)).toBe(false)
  })
})

describe('canBuildPlan', () => {
  it('allows a plan before set-up and after "Fazer depois", not after a full set-up', () => {
    expect(canBuildPlan(status())).toBe(true)
    expect(canBuildPlan(status({ done: true, skipped: true }))).toBe(true)
    expect(canBuildPlan(status({ done: true }))).toBe(false)
    expect(canBuildPlan(null)).toBe(false)
  })
})

describe('personal income per profile', () => {
  it('CLT: the net salary', () => {
    expect(personalIncomeOf(income({ profile: 'clt', salaryCents: 500_000, revenueCents: 900_000 }))).toBe(500_000)
  })

  it('CNPJ: revenue − costs, whatever the owner takes out', () => {
    const cnpj = income({ profile: 'cnpj', salaryCents: 500_000, revenueCents: 2_000_000, costsCents: 300_000, withdrawalCents: 1_000_000 })
    expect(personalIncomeOf(cnpj)).toBe(1_700_000)
  })

  it('CNPJ without costs: the revenue', () => {
    expect(personalIncomeOf(income({ profile: 'cnpj', revenueCents: 1_000_000 }))).toBe(1_000_000)
  })

  it('both: salary + revenue − costs', () => {
    const both = income({ profile: 'both', salaryCents: 400_000, revenueCents: 1_000_000, costsCents: 100_000 })
    expect(personalIncomeOf(both)).toBe(1_300_000)
  })

  it('incomeFor drops the fields the profile does not ask for', () => {
    const typed = income({ profile: 'clt', salaryCents: 1, revenueCents: 2, costsCents: 3, withdrawalCents: 4 })
    expect(incomeFor(typed)).toEqual(income({ profile: 'clt', salaryCents: 1 }))
    expect(incomeFor({ ...typed, profile: 'cnpj' })).toEqual(
      income({ profile: 'cnpj', revenueCents: 2, costsCents: 3, withdrawalCents: 4 }),
    )
  })

  it('suggests taking out what the company keeps after costs', () => {
    expect(suggestedWithdrawal(2_000_000, 300_000)).toBe(1_700_000)
    expect(suggestedWithdrawal(100_000, 300_000)).toBe(0)
  })
})

describe('suggestPlan', () => {
  const base = 1_000_000

  it('every step skipped: 50% fixos, 30% dia a dia, 20% poupança, nothing left for Outros', () => {
    expect(suggestPlan(base, NO_ANSWERS)).toEqual({
      incomeCents: base,
      amounts: { fixed: 500_000, cards: 0, daily: 300_000, savings: 200_000, other: 0 },
      overCents: 0,
    })
  })

  it('"Não sei" on fixed expenses: 50% of the income', () => {
    expect(suggestPlan(base, { ...NO_ANSWERS, dailyCents: 100_000, savings: { type: 'amount', value: 50_000 } }).amounts.fixed).toBe(500_000)
  })

  it('"Não sei" on daily spending: 30% less what goes to the card statement', () => {
    expect(suggestPlan(base, { ...NO_ANSWERS, cardsCents: 120_000 }).amounts).toMatchObject({ cards: 120_000, daily: 180_000 })
    expect(suggestPlan(base, { ...NO_ANSWERS, cardsCents: 400_000 }).amounts.daily).toBe(0)
  })

  it('"Não sei" on savings: 20%, or what is left when less', () => {
    expect(suggestPlan(base, { ...NO_ANSWERS, fixedCents: 400_000, dailyCents: 200_000 }).amounts.savings).toBe(200_000)
    expect(suggestPlan(base, { ...NO_ANSWERS, fixedCents: 700_000, dailyCents: 200_000 }).amounts.savings).toBe(100_000)
    expect(suggestPlan(base, { ...NO_ANSWERS, fixedCents: 900_000, dailyCents: 200_000 }).amounts.savings).toBe(0)
  })

  it('savings typed in R$ or %', () => {
    expect(suggestPlan(base, { ...NO_ANSWERS, savings: { type: 'amount', value: 123_456 } }).amounts.savings).toBe(123_456)
    expect(suggestPlan(base, { ...NO_ANSWERS, savings: { type: 'percent', value: 1500 } }).amounts.savings).toBe(150_000)
  })

  it('Outros takes the remainder, so the plan totals the income to the cent', () => {
    const plan = suggestPlan(1_234_567, { fixedCents: 400_000, dailyCents: 250_000, cardsCents: 100_001, savings: { type: 'percent', value: 1000 } })
    expect(plan.amounts).toEqual({ fixed: 400_000, cards: 100_001, daily: 250_000, savings: 123_457, other: 361_109 })
    const { fixed, cards, daily, savings, other } = plan.amounts
    expect(fixed + cards + daily + savings + other).toBe(1_234_567)
    expect(canStart(plan)).toBe(true)
  })
})

describe('planFromAmounts and canStart', () => {
  it('a plan above the income has Outros at zero and cannot start until adjusted', () => {
    const plan = planFromAmounts(1_000_000, { fixed: 700_000, cards: 100_000, daily: 200_000, savings: 50_000 })
    expect(plan.amounts.other).toBe(0)
    expect(plan.overCents).toBe(50_000)
    expect(canStart(plan)).toBe(false)
  })

  it('no income: nothing to start', () => {
    expect(canStart(planFromAmounts(0, { fixed: 0, cards: 0, daily: 0, savings: 0 }))).toBe(false)
  })
})

describe('ruleCheck (50-30-20)', () => {
  it('flags fixos above 50% and savings below 20%', () => {
    const plan = planFromAmounts(1_000_000, { fixed: 550_000, cards: 100_000, daily: 200_000, savings: 150_000 })
    expect(ruleCheck(plan)).toEqual({
      fixedShare: 5500,
      variableShare: 3000,
      savingsShare: 1500,
      fixedOver: true,
      savingsUnder: true,
    })
  })

  it('exactly on the rule raises nothing', () => {
    const check = ruleCheck(suggestPlan(1_000_000, NO_ANSWERS))
    expect(check.fixedOver).toBe(false)
    expect(check.savingsUnder).toBe(false)
  })
})

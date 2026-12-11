import { describe, expect, it } from 'vitest'
import type { BudgetGroup } from './budget.ts'
import { firstSteps, hintFor, hintTarget, isOnboardingSuggestion, stepTarget, type SetupFacts } from './setup.ts'

const NOTHING: SetupFacts = {
  checkingBalanceSet: false,
  cardIds: [],
  cardsHaveEntries: false,
  hasFixedExpense: false,
  hasSavingsBox: false,
  hasDailyExpense: false,
}
const options = { planSkipped: false, videoUrl: '', videoWatched: false }
const done = (facts: Partial<SetupFacts>) =>
  firstSteps({ ...NOTHING, ...facts }, options)
    .filter((step) => step.done)
    .map((step) => step.id)

describe('firstSteps', () => {
  it('starts with nothing done', () => {
    expect(firstSteps(NOTHING, options).map((step) => step.id)).toEqual(['balance', 'cards', 'fixed', 'box', 'expense'])
    expect(done({})).toEqual([])
  })

  it.each<[Partial<SetupFacts>, string]>([
    [{ checkingBalanceSet: true }, 'balance'],
    [{ cardIds: ['c1'] }, 'cards'],
    [{ hasFixedExpense: true }, 'fixed'],
    [{ hasSavingsBox: true }, 'box'],
    [{ hasDailyExpense: true }, 'expense'],
  ])('%o completes only "%s"', (facts, id) => {
    expect(done(facts)).toEqual([id])
  })

  it('has "plan" first only when the onboarding was skipped', () => {
    expect(firstSteps(NOTHING, { ...options, planSkipped: true })[0]).toEqual({ id: 'plan', done: false })
  })

  it('has the video last only with a URL, done once watched', () => {
    const withVideo = { ...options, videoUrl: 'https://example.com/v' }
    expect(firstSteps(NOTHING, withVideo).at(-1)).toEqual({ id: 'video', done: false })
    expect(firstSteps(NOTHING, { ...withVideo, videoWatched: true }).at(-1)).toEqual({ id: 'video', done: true })
  })

  it('links each step to its screen or sheet', () => {
    const month = '2026-12-01'
    expect(stepTarget('plan', month)).toBe('/boas-vindas')
    expect(stepTarget('balance', month)).toBe('/contas?abrir=saldo')
    expect(stepTarget('cards', month)).toBe('/contas?abrir=cartao')
    expect(stepTarget('fixed', month)).toBe('/mes/2026-12?aba=saidas&abrir=fixa')
    expect(stepTarget('box', month)).toBe('/contas?abrir=caixinha')
    expect(stepTarget('expense', month)).toBe('/?abrir=gasto')
  })
})

describe('hints', () => {
  it('shows nothing when nothing is missing or nothing is known', () => {
    const all: SetupFacts = {
      checkingBalanceSet: true,
      cardIds: ['c1'],
      cardsHaveEntries: true,
      hasFixedExpense: true,
      hasSavingsBox: true,
      hasDailyExpense: true,
    }
    for (const block of ['checking', 'cards', 'savings', 'expenses', 'plan'] as const) {
      expect(hintFor(block, all)).toBeNull()
      expect(hintFor(block, {})).toBeNull()
    }
  })

  it('offers what each block is missing', () => {
    expect(hintFor('checking', NOTHING)).toBe('balance')
    expect(hintFor('cards', NOTHING)).toBe('card')
    expect(hintFor('savings', NOTHING)).toBe('box')
    expect(hintFor('expenses', NOTHING)).toBe('fixed')
    expect(hintFor('plan', { planIsSuggestion: true })).toBe('plan')
  })

  it('asks for the statement only once there is a card', () => {
    expect(hintFor('cards', { ...NOTHING, cardIds: ['c1'] })).toBe('statement')
  })

  it('links each hint', () => {
    const month = '2026-12-01'
    expect(hintTarget('statement', month, { cardIds: ['c1'] })).toBe('/contas/cartoes/c1?abrir=fatura')
    expect(hintTarget('plan', month, {})).toBe('/mes/2026-12?aba=plano&abrir=ajustar')
    expect(hintTarget('card', month, {})).toBe('/contas?abrir=cartao')
    expect(hintTarget('box', month, {})).toBe('/contas?abrir=caixinha')
    expect(hintTarget('balance', month, {})).toBe('/contas?abrir=saldo')
    expect(hintTarget('fixed', month, {})).toBe('/mes/2026-12?aba=saidas&abrir=fixa')
  })
})

describe('isOnboardingSuggestion', () => {
  const group = (id: string, kind: BudgetGroup['kind'], value: number, sort: number): BudgetGroup => ({
    id,
    name: id,
    kind,
    defaultValue: { type: 'amount', value },
    sort,
    archived: false,
  })
  // Income 8,000.00: 50% fixed, 30% daily, 20% savings.
  const suggested = [
    group('fixos', 'items', 400_000, 1),
    group('cartoes', 'cards', 0, 2),
    group('dia', 'daily', 240_000, 3),
    group('poupanca', 'savings', 160_000, 4),
    group('outros', 'items', 0, 5),
  ]

  it('is true for the 50-30-20 amounts the onboarding saves', () => {
    expect(isOnboardingSuggestion(suggested)).toBe(true)
  })

  it('is false once any amount changed', () => {
    const changed = suggested.map((g) => (g.id === 'dia' ? group('dia', 'daily', 200_000, 3) : g))
    expect(isOnboardingSuggestion(changed)).toBe(false)
  })

  it('is false for a new household (all zero) and for a plan in percents', () => {
    expect(isOnboardingSuggestion(suggested.map((g) => ({ ...g, defaultValue: { type: 'amount' as const, value: 0 } })))).toBe(false)
    expect(
      isOnboardingSuggestion([{ ...suggested[0]!, defaultValue: { type: 'percent', value: 5000 } }, ...suggested.slice(1)]),
    ).toBe(false)
  })
})

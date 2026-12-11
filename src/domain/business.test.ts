import { describe, expect, it } from 'vitest'
import {
  businessCosts,
  businessRevenue,
  netProfit,
  otherIncome,
  ownerSalary,
  personalIncome,
  personalToReceive,
  revenueToReceive,
  salaryIncome,
  suggestedDistribution,
  type IncomeItem,
} from './business.ts'

// Fake values only.
function item(kind: IncomeItem['kind'], amountCents: number, extra: Partial<IncomeItem> = {}): IncomeItem {
  return { kind, amountCents, isOwnerSalary: false, status: 'pending', ...extra }
}

const acceptance = [
  item('business_revenue', 1_000_000),
  item('business_cost', 100_000, { isOwnerSalary: true }),
  item('business_cost', 200_000),
]

describe('business income', () => {
  it('revenue 10,000.00, costs 3,000.00 (owner salary 1,000.00) → net profit 7,000.00, personal income 8,000.00', () => {
    expect(businessRevenue(acceptance)).toBe(1_000_000)
    expect(businessCosts(acceptance)).toBe(300_000)
    expect(ownerSalary(acceptance)).toBe(100_000)
    expect(netProfit(acceptance)).toBe(700_000)
    expect(personalIncome(acceptance)).toBe(800_000)
  })

  it('keeps personal-income items out of net profit and personal income (ADR-016)', () => {
    const items = [...acceptance, item('personal_income', 50_000)]
    expect(otherIncome(items)).toBe(50_000)
    expect(netProfit(items)).toBe(700_000)
    expect(personalIncome(items)).toBe(800_000)
  })

  it('ignores outflow kinds', () => {
    const items = [...acceptance, item('fixed', 99_999), item('other_outflow', 11_111)]
    expect(netProfit(items)).toBe(700_000)
    expect(personalIncome(items)).toBe(800_000)
  })

  it('only counts the owner salary flag on business costs', () => {
    expect(ownerSalary([item('business_revenue', 5_000, { isOwnerSalary: true })])).toBe(0)
  })

  it('allows a negative net profit', () => {
    const items = [item('business_revenue', 100_000), item('business_cost', 150_000, { isOwnerSalary: true })]
    expect(netProfit(items)).toBe(-50_000)
    expect(personalIncome(items)).toBe(100_000)
  })

  it('is zero for an empty month', () => {
    expect(netProfit([])).toBe(0)
    expect(personalIncome([])).toBe(0)
    expect(revenueToReceive([])).toBe(0)
  })

  it('sums revenue still to be received', () => {
    const items = [
      item('business_revenue', 300_000),
      item('business_revenue', 200_000, { status: 'done' }),
      item('personal_income', 40_000),
      item('business_cost', 10_000),
    ]
    expect(revenueToReceive(items)).toBe(300_000)
  })
})

describe('suggestedDistribution', () => {
  it('is what is left to distribute, capped at the business balance', () => {
    // Net profit 7,000, 4,000 already distributed: 3,000 left, the account holds 5,000.
    expect(suggestedDistribution(500_000, 700_000, 400_000)).toBe(300_000)
    // A cost above plan left only 2,000 in the account.
    expect(suggestedDistribution(200_000, 700_000, 400_000)).toBe(200_000)
  })

  it('is never negative', () => {
    expect(suggestedDistribution(-10_000, 700_000, 0)).toBe(0)
    expect(suggestedDistribution(500_000, 300_000, 400_000)).toBe(0)
    expect(suggestedDistribution(500_000, -100_000, 0)).toBe(0)
  })
})

describe('salary (ADR-050)', () => {
  const clt = [item('personal_income', 500_000, { isSalary: true }), item('personal_income', 30_000)]

  it('a salary counts in personal income; a reimbursement still does not', () => {
    expect(salaryIncome(clt)).toBe(500_000)
    expect(personalIncome(clt)).toBe(500_000)
    expect(otherIncome(clt)).toBe(530_000)
  })

  it('adds to the business side for someone with both', () => {
    expect(personalIncome([...clt, ...acceptance])).toBe(1_300_000)
  })

  it('only counts the flag on personal income', () => {
    expect(personalIncome([item('business_revenue', 100_000, { isSalary: true })])).toBe(100_000)
    expect(salaryIncome([item('business_revenue', 100_000, { isSalary: true })])).toBe(0)
  })

  it('a salary not yet received is still to come to the owner', () => {
    expect(personalToReceive(clt, 0)).toBe(500_000)
    expect(personalToReceive([{ ...clt[0]!, status: 'done' }], 0)).toBe(0)
  })
})

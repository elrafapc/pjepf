import { describe, expect, it } from 'vitest'
import {
  balance,
  balancesByAccount,
  checkingIncome,
  checkingMovement,
  checkingOutflow,
  goalProgress,
  planMovement,
  reconciliationAdjustment,
  transactionOrigin,
} from './balances.ts'

// Fake values only.
describe('balance', () => {
  it('is the opening balance plus the signed transactions', () => {
    expect(balance(100_000, [{ amountCents: 50_000 }, { amountCents: -30_000 }, { amountCents: -1 }])).toBe(119_999)
  })

  it('is the opening balance when there are no transactions', () => {
    expect(balance(100_000, [])).toBe(100_000)
  })

  it('can go negative', () => {
    expect(balance(0, [{ amountCents: -8_500 }])).toBe(-8_500)
  })
})

describe('balancesByAccount', () => {
  it('adds each transaction to its own account and ignores unknown accounts', () => {
    const balances = balancesByAccount(
      [
        { id: 'checking', openingBalanceCents: 10_000 },
        { id: 'box', openingBalanceCents: 0 },
      ],
      [
        { accountId: 'checking', amountCents: -5_000 },
        { accountId: 'box', amountCents: 5_000 },
        { accountId: 'box', amountCents: 12 },
        { accountId: 'archived', amountCents: 999 },
      ],
    )
    expect(Object.fromEntries(balances)).toEqual({ checking: 5_000, box: 5_012 })
  })
})

describe('goalProgress', () => {
  it('is null without a goal', () => {
    expect(goalProgress(10_000, null)).toBeNull()
    expect(goalProgress(10_000, 0)).toBeNull()
  })

  it('reports percent reached and what is missing', () => {
    expect(goalProgress(25_000, 100_000)).toEqual({ ratio: 0.25, percent: 25, reached: false, missingCents: 75_000 })
  })

  it('never shows 100% before the goal is reached', () => {
    expect(goalProgress(99_999, 100_000)).toMatchObject({ percent: 99, reached: false, missingCents: 1 })
  })

  it('goes past 100% once reached', () => {
    expect(goalProgress(120_000, 100_000)).toMatchObject({ percent: 120, reached: true, missingCents: 0 })
  })

  it('treats a negative balance as nothing saved', () => {
    expect(goalProgress(-500, 100_000)).toMatchObject({ ratio: 0, percent: 0, missingCents: 100_500 })
  })
})

describe('reconciliationAdjustment', () => {
  it('is negative when the bank has less than recorded (unlogged spending)', () => {
    expect(reconciliationAdjustment(150_000, 141_500)).toBe(-8_500)
  })

  it('is positive when the bank has more than recorded', () => {
    expect(reconciliationAdjustment(-1_000, 2_000)).toBe(3_000)
  })

  it('is zero when they match', () => {
    expect(reconciliationAdjustment(10_000, 10_000)).toBe(0)
  })
})

describe('checkingIncome', () => {
  const base = { isOwnerSalary: false, amountCents: 100_000 }

  it("counts the owner's salary and personal income", () => {
    expect(checkingIncome({ ...base, kind: 'business_cost', isOwnerSalary: true })).toBe(100_000)
    expect(checkingIncome({ ...base, kind: 'personal_income' })).toBe(100_000)
  })

  it('ignores business revenue, other business costs and outflows', () => {
    expect(checkingIncome({ ...base, kind: 'business_revenue' })).toBe(0)
    expect(checkingIncome({ ...base, kind: 'business_cost' })).toBe(0)
    expect(checkingIncome({ ...base, kind: 'fixed' })).toBe(0)
    expect(checkingIncome({ ...base, kind: 'other_outflow' })).toBe(0)
  })
})

describe('checkingOutflow / checkingMovement', () => {
  const base = { isOwnerSalary: false, amountCents: 100_000 }

  it('counts fixed expenses and other outflows as leaving checking', () => {
    expect(checkingOutflow({ ...base, kind: 'fixed' })).toBe(100_000)
    expect(checkingOutflow({ ...base, kind: 'other_outflow' })).toBe(100_000)
  })

  it('ignores income and business items', () => {
    expect(checkingOutflow({ ...base, kind: 'personal_income' })).toBe(0)
    expect(checkingOutflow({ ...base, kind: 'business_revenue' })).toBe(0)
    expect(checkingOutflow({ ...base, kind: 'business_cost', isOwnerSalary: true })).toBe(0)
  })

  it('signs the movement: + income, − outflow, 0 otherwise', () => {
    expect(checkingMovement({ ...base, kind: 'personal_income' })).toBe(100_000)
    expect(checkingMovement({ ...base, kind: 'business_cost', isOwnerSalary: true })).toBe(100_000)
    expect(checkingMovement({ ...base, kind: 'fixed' })).toBe(-100_000)
    expect(checkingMovement({ ...base, kind: 'other_outflow' })).toBe(-100_000)
    expect(checkingMovement({ ...base, kind: 'business_cost' })).toBe(0)
  })
})

describe('planMovement', () => {
  const base = { isOwnerSalary: false, amountCents: 100_000 }

  it('moves business revenue into and business costs out of the business account', () => {
    expect(planMovement({ ...base, kind: 'business_revenue' })).toEqual({ checking: 0, business: 100_000 })
    expect(planMovement({ ...base, kind: 'business_cost' })).toEqual({ checking: 0, business: -100_000 })
  })

  it("moves the owner's salary from the business account to checking", () => {
    expect(planMovement({ ...base, kind: 'business_cost', isOwnerSalary: true })).toEqual({
      checking: 100_000,
      business: -100_000,
    })
  })

  it('leaves personal items on checking only', () => {
    expect(planMovement({ ...base, kind: 'personal_income' })).toEqual({ checking: 100_000, business: 0 })
    expect(planMovement({ ...base, kind: 'fixed' })).toEqual({ checking: -100_000, business: 0 })
    expect(planMovement({ ...base, kind: 'other_outflow' })).toEqual({ checking: -100_000, business: 0 })
  })

  it('moves nothing for a zero amount', () => {
    expect(planMovement({ ...base, amountCents: 0, kind: 'business_revenue' })).toEqual({ checking: 0, business: 0 })
  })

  // Fake values: revenue 10,000 received, costs 3,000 paid plus the owner's salary 1,000, distribution 4,000.
  it('adds up a month in both accounts', () => {
    const items = [
      { ...base, kind: 'business_revenue' as const, amountCents: 1_000_000 },
      { ...base, kind: 'business_cost' as const, amountCents: 300_000 },
      { ...base, kind: 'business_cost' as const, amountCents: 100_000, isOwnerSalary: true },
    ]
    const moves = items.map(planMovement)
    const distribution = 400_000
    const business = moves.reduce((total, move) => total + move.business, 0) - distribution
    const checking = moves.reduce((total, move) => total + move.checking, 0) + distribution
    expect(business).toBe(200_000)
    expect(checking).toBe(500_000)
  })
})

describe('transactionOrigin', () => {
  it('a transaction with a month entry, or an income, comes from the plan', () => {
    expect(transactionOrigin({ type: 'expense', monthEntryId: 'entry-1' })).toBe('plan')
    expect(transactionOrigin({ type: 'income', monthEntryId: 'entry-1' })).toBe('plan')
    expect(transactionOrigin({ type: 'income', monthEntryId: null })).toBe('plan')
  })

  it('daily expenses, adjustments and pre-loaded statements are manual', () => {
    expect(transactionOrigin({ type: 'expense', monthEntryId: null })).toBe('manual')
    expect(transactionOrigin({ type: 'adjustment', monthEntryId: null })).toBe('manual')
    expect(transactionOrigin({ type: 'preloaded_statement', monthEntryId: null, purchaseGroup: null })).toBe('manual')
  })

  it('a card installment belongs to its purchase', () => {
    expect(transactionOrigin({ type: 'expense', monthEntryId: null, purchaseGroup: 'purchase-1' })).toBe('purchase')
  })

  it('transfers, yields and withdrawals are neither', () => {
    for (const type of ['transfer', 'yield', 'withdrawal']) {
      expect(transactionOrigin({ type, monthEntryId: null })).toBe('other')
    }
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const {
  createDistribution,
  deleteDistribution,
  DistributionTooLargeError,
  getBusinessMonth,
  PROFIT_DESCRIPTION,
  updateDistribution,
} = await import('./profitDistribution.ts')
const { createBusinessTransfer, createPlanIncome, getBalance } = await import('./transactions.ts')
const { NoBusinessAccountError, NoCheckingAccountError } = await import('./accounts.ts')
const { toAccount } = await import('./accounts.ts')

// Fake values only.
const HOUSEHOLD = 'household-1'
const MONTH = '2026-03-01'
const DATE = '2026-03-15'

beforeEach(() => {
  db.fake = createFakeSupabase({
    transactions: { category_id: null, description: null, transfer_group: null, month_entry_id: null },
  })
})

const accountRow = (id: string, type: string, opening: number) => ({
  id,
  household_id: HOUSEHOLD,
  type,
  name: id,
  archived: false,
  opening_balance_cents: opening,
  opening_date: '2026-01-01',
  bank: null,
  goal_cents: null,
  closing_day: null,
  due_day: null,
  created_at: '2026-01-01T00:00:00Z',
})

function seed({ business = 500_000, checking = true } = {}) {
  const rows = [accountRow('business-1', 'business', business)]
  if (checking) rows.push(accountRow('checking-1', 'checking', 0))
  db.fake.seed('accounts', rows)
  return {
    business: toAccount(rows[0] as never),
    checking: rows[1] ? toAccount(rows[1] as never) : null,
  }
}

describe('getBusinessMonth', () => {
  it('has no account, balance or distributions without a business account', async () => {
    expect(await getBusinessMonth(MONTH)).toEqual({
      account: null,
      balanceCents: null,
      distributions: [],
      distributedCents: 0,
      toOwnerCents: 0,
      checkingBalanceCents: null,
    })
  })

  it("counts the owner's salary paid in what went to the owner, not as a distribution", async () => {
    const { business, checking } = seed()
    await createBusinessTransfer({ business, checking: checking!, amountCents: 30_000, month: MONTH, description: 'Pró-labore', monthEntryId: 'entry-1', date: DATE })
    expect(await getBusinessMonth(MONTH)).toMatchObject({ toOwnerCents: 30_000, distributedCents: 0, distributions: [] })
    await createDistribution(MONTH, { amountCents: 100_000, date: DATE })
    expect(await getBusinessMonth(MONTH)).toMatchObject({
      toOwnerCents: 130_000,
      distributedCents: 100_000,
      balanceCents: 370_000,
      checkingBalanceCents: 130_000,
    })
  })

  it("lists only the month's distributions, not the owner's salary nor other months", async () => {
    const { business, checking } = seed()
    await createDistribution(MONTH, { amountCents: 100_000, date: '2026-03-10' })
    await createDistribution(MONTH, { amountCents: 50_000, date: '2026-03-20' })
    await createDistribution('2026-04-01', { amountCents: 70_000, date: '2026-04-02' })
    await createBusinessTransfer({ business, checking: checking!, amountCents: 30_000, month: MONTH, description: 'Pró-labore', monthEntryId: 'entry-1', date: DATE })

    const result = await getBusinessMonth(MONTH)
    expect(result.distributions.map((d) => [d.date, d.amountCents])).toEqual([
      ['2026-03-10', 100_000],
      ['2026-03-20', 50_000],
    ])
    expect(result.distributedCents).toBe(150_000)
    // + 300 of owner's salary; April's distribution stays out
    expect(result.toOwnerCents).toBe(180_000)
    // 5,000 − 1,000 − 500 − 700 − 300
    expect(result.balanceCents).toBe(250_000)
  })
})

describe('createDistribution', () => {
  it('moves the amount from the business account to checking, as a transfer described as such', async () => {
    const { business, checking } = seed()
    await createDistribution(MONTH, { amountCents: 200_000, date: DATE })
    expect(await getBalance(business)).toBe(300_000)
    expect(await getBalance(checking!)).toBe(200_000)
    expect(db.fake.tables.transactions).toEqual([
      expect.objectContaining({ account_id: 'business-1', amount_cents: -200_000, type: 'transfer', competence_month: MONTH, description: PROFIT_DESCRIPTION, month_entry_id: null }),
      expect.objectContaining({ account_id: 'checking-1', amount_cents: 200_000, type: 'transfer', competence_month: MONTH, description: PROFIT_DESCRIPTION }),
    ])
  })

  it('allows partial distributions, several per month, up to the business balance', async () => {
    const { business } = seed()
    await createDistribution(MONTH, { amountCents: 300_000, date: DATE })
    await createDistribution(MONTH, { amountCents: 200_000, date: DATE })
    expect(await getBalance(business)).toBe(0)
    await expect(createDistribution(MONTH, { amountCents: 1, date: DATE })).rejects.toBeInstanceOf(DistributionTooLargeError)
  })

  it('counts revenue received into the business account as available', async () => {
    const { business } = seed({ business: 0 })
    await createPlanIncome({ account: business, amountCents: 100_000, month: MONTH, description: 'Cliente', date: DATE })
    await expect(createDistribution(MONTH, { amountCents: 100_000, date: DATE })).resolves.toMatchObject({ amountCents: 100_000 })
  })

  it('needs both accounts and a valid amount', async () => {
    await expect(createDistribution(MONTH, { amountCents: 1, date: DATE })).rejects.toBeInstanceOf(NoBusinessAccountError)
    seed({ checking: false })
    await expect(createDistribution(MONTH, { amountCents: 1, date: DATE })).rejects.toBeInstanceOf(NoCheckingAccountError)
    await expect(createDistribution(MONTH, { amountCents: 0, date: DATE })).rejects.toThrow('Invalid amount')
    await expect(createDistribution('2026-03', { amountCents: 1, date: DATE })).rejects.toThrow('Invalid month')
  })
})

describe('updateDistribution / deleteDistribution', () => {
  it('changes amount and date of both legs, keeping the month', async () => {
    const { business, checking } = seed()
    const created = await createDistribution(MONTH, { amountCents: 200_000, date: DATE })
    await updateDistribution(created.transferGroup, { amountCents: 500_000, date: '2026-04-02' })
    expect(await getBalance(business)).toBe(0)
    expect(await getBalance(checking!)).toBe(500_000)
    const [distribution] = (await getBusinessMonth(MONTH)).distributions
    expect(distribution).toMatchObject({ amountCents: 500_000, date: '2026-04-02' })
  })

  it('refuses an amount above what the business would hold without it', async () => {
    seed()
    const created = await createDistribution(MONTH, { amountCents: 200_000, date: DATE })
    await expect(updateDistribution(created.transferGroup, { amountCents: 500_001, date: DATE })).rejects.toBeInstanceOf(
      DistributionTooLargeError,
    )
  })

  it('deletes both legs, and refuses what is not a distribution', async () => {
    const { business, checking } = seed()
    const created = await createDistribution(MONTH, { amountCents: 200_000, date: DATE })
    await deleteDistribution(created.transferGroup)
    expect(await getBalance(business)).toBe(500_000)
    expect(await getBalance(checking!)).toBe(0)
    const [salary] = await createBusinessTransfer({ business, checking: checking!, amountCents: 1, month: MONTH, description: 'Pró-labore', monthEntryId: 'entry-1', date: DATE })
    await expect(deleteDistribution(salary.transferGroup!)).rejects.toThrow('Not a profit distribution')
  })
})

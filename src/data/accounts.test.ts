import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const {
  createAccount,
  getBusinessAccount,
  getCheckingAccount,
  listAccounts,
  markEmergencyFund,
  NoBusinessAccountError,
  NoCheckingAccountError,
  requireBusinessAccount,
  requireCheckingAccount,
  updateGoal,
} = await import('./accounts.ts')

// Fake values only.
const HOUSEHOLD = 'household-1'

beforeEach(() => {
  db.fake = createFakeSupabase({
    accounts: { archived: false, opening_date: '2026-12-01', bank: null, goal_cents: null, closing_day: null, due_day: null },
  })
})

describe('createAccount', () => {
  it('creates a savings box with bank, opening balance and goal', async () => {
    const box = await createAccount(HOUSEHOLD, {
      type: 'savings',
      name: '  Reserva  ',
      bank: ' Banco X ',
      openingBalanceCents: 10_000,
      goalCents: 100_000,
    })
    expect(box).toMatchObject({ type: 'savings', name: 'Reserva', bank: 'Banco X', openingBalanceCents: 10_000, goalCents: 100_000 })
    expect(db.fake.tables.accounts?.[0]).toMatchObject({ household_id: HOUSEHOLD, opening_balance_cents: 10_000 })
  })

  it('stores no goal when it is zero and no bank when blank', async () => {
    const box = await createAccount(HOUSEHOLD, { type: 'savings', name: 'Sobra', bank: ' ', openingBalanceCents: 0, goalCents: 0 })
    expect(box).toMatchObject({ bank: null, goalCents: null })
  })

  it('allows a checking account to start overdrawn', async () => {
    const checking = await createAccount(HOUSEHOLD, { type: 'checking', name: 'Conta', openingBalanceCents: -5_000 })
    expect(checking.openingBalanceCents).toBe(-5_000)
  })

  it('allows only one checking account', async () => {
    await createAccount(HOUSEHOLD, { type: 'checking', name: 'Conta', openingBalanceCents: 0 })
    await expect(createAccount(HOUSEHOLD, { type: 'checking', name: 'Outra', openingBalanceCents: 0 })).rejects.toThrow(
      'already has a checking account',
    )
  })

  it('creates one business account (Conta PJ) with the current bank balance', async () => {
    const business = await createAccount(HOUSEHOLD, { type: 'business', name: 'Conta PJ', openingBalanceCents: 250_000 })
    expect(business).toMatchObject({ type: 'business', name: 'Conta PJ', openingBalanceCents: 250_000 })
    await expect(createAccount(HOUSEHOLD, { type: 'business', name: 'Outra', openingBalanceCents: 0 })).rejects.toThrow(
      'already has a business account',
    )
    await expect(
      createAccount(HOUSEHOLD, { type: 'business', name: 'X', openingBalanceCents: 0, goalCents: 1 }),
    ).rejects.toThrow('Only a savings box has a goal')
  })

  it('validates input', async () => {
    await expect(createAccount(HOUSEHOLD, { type: 'savings', name: ' ', openingBalanceCents: 0 })).rejects.toThrow('Name is required')
    await expect(createAccount(HOUSEHOLD, { type: 'savings', name: 'X', openingBalanceCents: 0.5 })).rejects.toThrow('Invalid opening balance')
    await expect(createAccount(HOUSEHOLD, { type: 'checking', name: 'X', openingBalanceCents: 0, goalCents: 1 })).rejects.toThrow(
      'Only a savings box has a goal',
    )
  })

  it('reports database errors', async () => {
    db.fake.failNext('boom', { op: 'insert' })
    await expect(createAccount(HOUSEHOLD, { type: 'savings', name: 'X', openingBalanceCents: 0 })).rejects.toThrow(
      'Failed to create account: boom',
    )
  })
})

describe('listAccounts / getCheckingAccount', () => {
  it('lists active accounts only', async () => {
    db.fake.seed('accounts', [
      { household_id: HOUSEHOLD, type: 'checking', name: 'Conta', opening_balance_cents: '0' },
      { household_id: HOUSEHOLD, type: 'savings', name: 'Velha', opening_balance_cents: 0, archived: true },
      { household_id: HOUSEHOLD, type: 'savings', name: 'Reserva', opening_balance_cents: '2500', goal_cents: '9000' },
    ])
    const accounts = await listAccounts()
    expect(accounts.map((account) => account.name)).toEqual(['Conta', 'Reserva'])
    // bigint columns can come back as strings
    expect(accounts[1]).toMatchObject({ openingBalanceCents: 2500, goalCents: 9000 })
  })

  it('finds the checking account, or null / an error without one', async () => {
    expect(await getCheckingAccount()).toBeNull()
    await expect(requireCheckingAccount()).rejects.toBeInstanceOf(NoCheckingAccountError)
    await createAccount(HOUSEHOLD, { type: 'checking', name: 'Conta', openingBalanceCents: 0 })
    expect(await requireCheckingAccount()).toMatchObject({ type: 'checking', name: 'Conta' })
  })
})

describe('getBusinessAccount', () => {
  it('finds the business account, or null / an error without one', async () => {
    await createAccount(HOUSEHOLD, { type: 'checking', name: 'Conta', openingBalanceCents: 0 })
    expect(await getBusinessAccount()).toBeNull()
    await expect(requireBusinessAccount()).rejects.toBeInstanceOf(NoBusinessAccountError)
    await createAccount(HOUSEHOLD, { type: 'business', name: 'Conta PJ', openingBalanceCents: 0 })
    expect(await requireBusinessAccount()).toMatchObject({ type: 'business', name: 'Conta PJ' })
  })
})

describe('account colors (ADR-041)', () => {
  it('gives a new account its default color and lets "Editar" change it, never the balance', async () => {
    const { createAccount, updateAccount } = await import('./accounts.ts')
    const created = await createAccount('household-1', { type: 'business', name: 'Conta PJ', openingBalanceCents: 1_000 })
    expect(created.color).toBe('yellow')
    const updated = await updateAccount(created.id, { name: ' PJ ', bank: ' ', color: 'teal' })
    expect(updated).toMatchObject({ name: 'PJ', bank: null, color: 'teal', openingBalanceCents: 1_000 })
    await expect(updateAccount(created.id, { name: 'PJ', bank: null, color: 'beige' as never })).rejects.toThrow('Invalid color')
  })
})

describe('emergency fund (ADR-056)', () => {
  const reserve = { type: 'savings', name: 'Reserva', openingBalanceCents: 0, isEmergencyFund: true } as const

  it('creates a marked box, and only one per household', async () => {
    expect(await createAccount(HOUSEHOLD, { ...reserve, goalCents: 500_000 })).toMatchObject({ isEmergencyFund: true, goalCents: 500_000 })
    await expect(createAccount(HOUSEHOLD, reserve)).rejects.toThrow('already has an emergency fund')
    const other = await createAccount(HOUSEHOLD, { type: 'savings', name: 'Viagem', openingBalanceCents: 0 })
    expect(other.isEmergencyFund).toBeUndefined()
    await expect(markEmergencyFund(other)).rejects.toThrow('already has an emergency fund')
  })

  it('marks an existing box and changes its goal, never its balance', async () => {
    const box = await createAccount(HOUSEHOLD, { type: 'savings', name: 'Sobra', openingBalanceCents: 1_000 })
    expect(await markEmergencyFund(box)).toMatchObject({ isEmergencyFund: true, openingBalanceCents: 1_000 })
    expect(await updateGoal(box, 700_000)).toMatchObject({ goalCents: 700_000, isEmergencyFund: true, openingBalanceCents: 1_000 })
    await expect(updateGoal(box, 0)).rejects.toThrow('Goal is required')
  })

  it('is only for savings boxes', async () => {
    await expect(createAccount(HOUSEHOLD, { ...reserve, type: 'checking' })).rejects.toThrow('Only a savings box')
    const checking = await createAccount(HOUSEHOLD, { type: 'checking', name: 'Conta', openingBalanceCents: 0 })
    await expect(markEmergencyFund(checking)).rejects.toThrow('Only a savings box')
    await expect(updateGoal(checking, 100)).rejects.toThrow('Only a savings box')
  })
})

describe('a reserve that follows the suggestion', () => {
  const reserve = { type: 'savings', name: 'Reserva', openingBalanceCents: 0, isEmergencyFund: true } as const

  it('follows when created from the suggestion, unless told otherwise', async () => {
    const box = await createAccount(HOUSEHOLD, reserve)
    expect(box.followSuggestion).toBe(true)
    expect((await updateGoal(box, 100_000, false)).followSuggestion).toBeUndefined()
  })

  it('does not follow with a goal typed at creation, nor when an existing box is marked', async () => {
    expect((await createAccount(HOUSEHOLD, { ...reserve, followSuggestion: false })).followSuggestion).toBeUndefined()
    db.fake.tables.accounts = []
    const box = await createAccount(HOUSEHOLD, { type: 'savings', name: 'Sobra', openingBalanceCents: 0 })
    expect((await markEmergencyFund(box)).followSuggestion).toBeUndefined()
  })
})

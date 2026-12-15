import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '../test/fakeSupabase.ts'

const db = vi.hoisted(() => ({ fake: undefined as unknown as FakeSupabase }))
vi.mock('./client.ts', () => ({ getClient: () => db.fake.client }))

const { createAccount } = await import('./accounts.ts')
const {
  createCard,
  createCardPurchase,
  createPreloadedStatement,
  CardStillOwedError,
  deleteCardPurchase,
  deletePreloadedStatement,
  PreloadedStatementExistsError,
  removeCard,
  updateCard,
  updatePreloadedStatement,
  getCard,
  getCardPurchase,
  listCards,
  listStatementTransactions,
  payStatement,
  reconcileStatement,
  updateCardPurchase,
} = await import('./cards.ts')
const { getBalance, listTransactions, updateManualTransaction } = await import('./transactions.ts')
const { statementSummary } = await import('../domain/installments.ts')
const { spendingByCategory } = await import('../domain/spending.ts')

// Fake values only. Acceptance card: closes on the 5th, due on the 12th.
const HOUSEHOLD = 'household-1'

beforeEach(() => {
  db.fake = createFakeSupabase({
    accounts: { in_use: true, archived: false, opening_date: '2026-12-01', bank: null, goal_cents: null, closing_day: null, due_day: null },
    transactions: {
      category_id: null,
      description: null,
      transfer_group: null,
      month_entry_id: null,
      invoice_month: null,
      installment_number: null,
      installment_count: null,
      purchase_group: null,
    },
  })
})

async function setup() {
  const checking = await createAccount(HOUSEHOLD, { type: 'checking', name: 'Conta', openingBalanceCents: 100_000 })
  const card = await createCard(HOUSEHOLD, { name: 'Cartão A', bank: ' Banco X ', closingDay: 5, dueDay: 12 })
  return { checking, card }
}

async function statement(cardId: string, month: string) {
  const transactions = (await listStatementTransactions(month)).filter((transaction) => transaction.accountId === cardId)
  return statementSummary(transactions, month)
}

describe('createCard / listCards', () => {
  it('creates a card with closing and due days and no opening balance', async () => {
    const { card } = await setup()
    expect(card).toMatchObject({ type: 'card', name: 'Cartão A', bank: 'Banco X', closingDay: 5, dueDay: 12, openingBalanceCents: 0 })
    expect(await getCard(card.id)).toEqual(card)
  })

  it('lists only active cards, and several of them', async () => {
    const { card } = await setup()
    const other = await createCard(HOUSEHOLD, { name: 'Cartão B', closingDay: 28, dueDay: 5 })
    expect((await listCards()).map((item) => item.id)).toEqual([card.id, other.id])
  })

  it('validates name and days', async () => {
    await expect(createCard(HOUSEHOLD, { name: ' ', closingDay: 5, dueDay: 12 })).rejects.toThrow('Name is required')
    await expect(createCard(HOUSEHOLD, { name: 'X', closingDay: 0, dueDay: 12 })).rejects.toThrow('Invalid closing day')
    await expect(createCard(HOUSEHOLD, { name: 'X', closingDay: 5, dueDay: 32 })).rejects.toThrow('Invalid due day')
  })

  it('getCard refuses an account that is not a card', async () => {
    const { checking } = await setup()
    await expect(getCard(checking.id)).rejects.toThrow('not a card')
  })
})

describe('createCardPurchase', () => {
  it('a purchase on 12/03 goes to the Dec statement', async () => {
    const { card } = await setup()
    const [installment] = await createCardPurchase(card, {
      amountCents: 5_000,
      installments: 1,
      categoryId: 'cat-1',
      description: ' Farmácia ',
      date: '2026-12-03',
    })
    expect(installment).toMatchObject({
      accountId: card.id,
      type: 'expense',
      amountCents: -5_000,
      categoryId: 'cat-1',
      description: 'Farmácia',
      invoiceMonth: '2026-12-01',
      installmentNumber: 1,
      installmentCount: 1,
      competenceMonth: '2026-12-01',
    })
    expect((await statement(card.id, '2026-12-01')).totalCents).toBe(5_000)
  })

  it('12/06 in 3× of R$ 100.00 → Jan 33.34, Feb 33.33, Mar 33.33, in one request', async () => {
    const { card } = await setup()
    const installments = await createCardPurchase(card, {
      amountCents: 10_000,
      installments: 3,
      categoryId: 'cat-1',
      description: '',
      date: '2026-12-06',
    })
    expect(installments.map((item) => [item.invoiceMonth, item.amountCents, item.installmentNumber])).toEqual([
      ['2027-01-01', -3_334, 1],
      ['2027-02-01', -3_333, 2],
      ['2027-03-01', -3_333, 3],
    ])
    expect(new Set(installments.map((item) => item.purchaseGroup)).size).toBe(1)
    expect(installments[0]?.description).toBeNull()
    expect(db.fake.calls.filter((call) => call.table === 'transactions' && call.op === 'insert')).toHaveLength(1)
    expect((await statement(card.id, '2026-12-01')).status).toBe('empty')
    expect((await statement(card.id, '2027-02-01')).totalCents).toBe(3_333)
  })

  it('needs a positive amount, a category and a valid count', async () => {
    const { card } = await setup()
    const base = { amountCents: 100, installments: 1, categoryId: 'cat-1', description: '', date: '2026-12-03' }
    await expect(createCardPurchase(card, { ...base, amountCents: 0 })).rejects.toThrow('Invalid amount')
    await expect(createCardPurchase(card, { ...base, categoryId: '' })).rejects.toThrow('needs a category')
    await expect(createCardPurchase(card, { ...base, installments: 0 })).rejects.toThrow('installment count')
    expect(db.fake.tables.transactions ?? []).toHaveLength(0)
  })

  it('does not touch checking', async () => {
    const { checking, card } = await setup()
    await createCardPurchase(card, { amountCents: 10_000, installments: 2, categoryId: 'cat-1', description: '' })
    expect(await getBalance(checking)).toBe(100_000)
  })
})

describe('editing and deleting a purchase', () => {
  async function purchase() {
    const context = await setup()
    const [first] = await createCardPurchase(context.card, {
      amountCents: 10_000,
      installments: 3,
      categoryId: 'cat-1',
      description: 'Tênis',
      date: '2026-12-06',
    })
    return { ...context, group: first?.purchaseGroup ?? '' }
  }

  it('rebuilds the purchase from its installments', async () => {
    const { card, group } = await purchase()
    expect(await getCardPurchase(group)).toMatchObject({
      accountId: card.id,
      date: '2026-12-06',
      totalCents: 10_000,
      installments: 3,
      categoryId: 'cat-1',
      description: 'Tênis',
    })
  })

  it('an edit replaces every installment (amount, count, category, date)', async () => {
    const { card, group } = await purchase()
    const edited = await updateCardPurchase(card, group, {
      amountCents: 6_000,
      installments: 2,
      categoryId: 'cat-2',
      description: 'Tênis',
      date: '2026-12-03',
    })
    expect(edited).toMatchObject({ totalCents: 6_000, installments: 2, categoryId: 'cat-2', date: '2026-12-03' })
    const rows = await listTransactions({ accountId: card.id })
    expect(rows.map((row) => [row.invoiceMonth, row.amountCents]).sort()).toEqual([
      ['2026-12-01', -3_000],
      ['2027-01-01', -3_000],
    ])
    expect(rows.every((row) => row.purchaseGroup === group)).toBe(true)
    expect((await statement(card.id, '2027-03-01')).status).toBe('empty')
  })

  it('an edit with the same number of installments keeps the rows, and so their author', async () => {
    const { card, group } = await purchase()
    const before = (await getCardPurchase(group)).transactions.map((row) => row.id)
    for (const row of db.fake.tables.transactions!) if (row.purchase_group === group) row.created_by = 'u2'
    const edited = await updateCardPurchase(card, group, {
      amountCents: 9_000,
      installments: 3,
      categoryId: 'cat-2',
      description: 'Bota',
      date: '2026-12-03',
    })
    expect(edited).toMatchObject({ totalCents: 9_000, description: 'Bota', date: '2026-12-03' })
    expect(edited.transactions.map((row) => row.id)).toEqual(before)
    expect(edited.transactions.every((row) => row.createdBy === 'u2')).toBe(true)
    // The author is never sent: the database decides it.
    const upsert = db.fake.calls.find((call) => call.op === 'upsert' && call.table === 'transactions')
    expect((upsert!.payload as object[]).every((row) => !('created_by' in row))).toBe(true)
  })

  it('keeps the purchase when the old installments cannot be deleted', async () => {
    const { card, group } = await purchase()
    db.fake.failNext('boom', { table: 'transactions', op: 'delete' })
    await expect(
      updateCardPurchase(card, group, { amountCents: 6_000, installments: 2, categoryId: 'cat-1', description: '', date: '2026-12-06' }),
    ).rejects.toThrow('boom')
    expect((await getCardPurchase(group)).totalCents).toBe(10_000)
    expect(await listTransactions({ accountId: card.id })).toHaveLength(3)
  })

  it('refuses a purchase of another card', async () => {
    const { group } = await purchase()
    const other = await createCard(HOUSEHOLD, { name: 'Cartão B', closingDay: 10, dueDay: 20 })
    await expect(
      updateCardPurchase(other, group, { amountCents: 1, installments: 1, categoryId: 'cat-1', description: '' }),
    ).rejects.toThrow('another card')
  })

  it('a delete removes every installment', async () => {
    const { card, group } = await purchase()
    await deleteCardPurchase(group)
    expect(await listTransactions({ accountId: card.id })).toHaveLength(0)
  })

  it('a delete removes every installment of that purchase only', async () => {
    const { card, group } = await purchase()
    await createCardPurchase(card, { amountCents: 2_000, installments: 2, categoryId: 'cat-1', description: 'Livro', date: '2026-12-06' })
    await deleteCardPurchase(group)
    const rows = await listTransactions({ accountId: card.id })
    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.description === 'Livro')).toBe(true)
    expect((await statement(card.id, '2027-03-01')).status).toBe('empty')
  })

  it('a single installment cannot be edited from the statement', async () => {
    const { card } = await purchase()
    const [installment] = await listTransactions({ accountId: card.id })
    await expect(updateManualTransaction(installment?.id ?? '', { amountCents: 1 })).rejects.toThrow('card purchases as a whole')
  })
})

describe('reconcileStatement', () => {
  it('records the difference to the real statement as a card adjustment on that statement', async () => {
    const { card } = await setup()
    await createCardPurchase(card, { amountCents: 9_334, installments: 1, categoryId: 'cat-1', description: '', date: '2026-12-03' })
    const adjustment = await reconcileStatement(card, '2026-12-01', 10_000, '2026-12-09')
    expect(adjustment).toMatchObject({
      accountId: card.id,
      type: 'adjustment',
      amountCents: -666,
      invoiceMonth: '2026-12-01',
      date: '2026-12-09',
    })
    expect((await statement(card.id, '2026-12-01')).totalCents).toBe(10_000)
  })

  it('a lower real statement lowers it; equal records nothing', async () => {
    const { card } = await setup()
    await createCardPurchase(card, { amountCents: 9_334, installments: 1, categoryId: 'cat-1', description: '', date: '2026-12-03' })
    expect(await reconcileStatement(card, '2026-12-01', 9_334)).toBeNull()
    await reconcileStatement(card, '2026-12-01', 9_000)
    expect((await statement(card.id, '2026-12-01')).totalCents).toBe(9_000)
  })

  it('ignores other cards and other statements', async () => {
    const { card } = await setup()
    const other = await createCard(HOUSEHOLD, { name: 'Cartão B', closingDay: 5, dueDay: 12 })
    await createCardPurchase(other, { amountCents: 5_000, installments: 1, categoryId: 'cat-1', description: '', date: '2026-12-03' })
    await createCardPurchase(card, { amountCents: 5_000, installments: 1, categoryId: 'cat-1', description: '', date: '2026-12-06' })
    const adjustment = await reconcileStatement(card, '2026-12-01', 2_000)
    expect(adjustment?.amountCents).toBe(-2_000)
  })

  it('rejects a negative statement', async () => {
    const { card } = await setup()
    await expect(reconcileStatement(card, '2026-12-01', -1)).rejects.toThrow('Invalid statement')
  })
})

describe('pre-loaded statements', () => {
  it('records a statement known only by its total, dated on its closing day', async () => {
    const { card } = await setup()
    const preloaded = await createPreloadedStatement(card, '2027-02-01', 80_000)
    expect(preloaded).toMatchObject({ type: 'preloaded_statement', amountCents: -80_000, invoiceMonth: '2027-02-01', date: '2027-02-05' })
    expect((await statement(card.id, '2027-02-01')).totalCents).toBe(80_000)
  })

  it('is summed with installments logged in the app on the same statement', async () => {
    const { card } = await setup()
    await createPreloadedStatement(card, '2027-02-01', 80_000)
    // 12/06 in 3×: Jan 33.34, Feb 33.33, Mar 33.33.
    await createCardPurchase(card, { amountCents: 10_000, installments: 3, categoryId: 'cat-1', description: 'Tênis', date: '2026-12-06' })
    expect((await statement(card.id, '2027-01-01')).totalCents).toBe(3_334)
    expect((await statement(card.id, '2027-02-01')).totalCents).toBe(83_333)
    expect((await statement(card.id, '2027-03-01')).totalCents).toBe(3_333)
  })

  it('allows one per card and statement', async () => {
    const { card } = await setup()
    const other = await createCard(HOUSEHOLD, { name: 'Cartão B', closingDay: 5, dueDay: 12 })
    await createPreloadedStatement(card, '2027-02-01', 80_000)
    await expect(createPreloadedStatement(card, '2027-02-01', 1_000)).rejects.toBeInstanceOf(PreloadedStatementExistsError)
    await expect(createPreloadedStatement(other, '2027-02-01', 1_000)).resolves.toMatchObject({ accountId: other.id })
    await expect(createPreloadedStatement(card, '2027-03-01', 1_000)).resolves.toMatchObject({ invoiceMonth: '2027-03-01' })
  })

  it('edits month and amount, moving the date to the new closing day', async () => {
    const { card } = await setup()
    const preloaded = await createPreloadedStatement(card, '2027-02-01', 80_000)
    const edited = await updatePreloadedStatement(card, preloaded.id, { invoiceMonth: '2027-03-01', amountCents: 75_000 })
    expect(edited).toMatchObject({ invoiceMonth: '2027-03-01', amountCents: -75_000, date: '2027-03-05', competenceMonth: '2027-03-01' })
    expect((await statement(card.id, '2027-02-01')).status).toBe('empty')
    expect((await statement(card.id, '2027-03-01')).totalCents).toBe(75_000)
    // Saving the same month again is not a duplicate of itself.
    await expect(updatePreloadedStatement(card, preloaded.id, { invoiceMonth: '2027-03-01', amountCents: 70_000 })).resolves.toBeTruthy()
  })

  it('refuses to move onto a month that already has one', async () => {
    const { card } = await setup()
    await createPreloadedStatement(card, '2027-02-01', 80_000)
    const march = await createPreloadedStatement(card, '2027-03-01', 10_000)
    await expect(updatePreloadedStatement(card, march.id, { invoiceMonth: '2027-02-01', amountCents: 10_000 })).rejects.toBeInstanceOf(
      PreloadedStatementExistsError,
    )
  })

  it('deletes only the pre-loaded statement', async () => {
    const { card } = await setup()
    const preloaded = await createPreloadedStatement(card, '2027-02-01', 80_000)
    await createCardPurchase(card, { amountCents: 10_000, installments: 3, categoryId: 'cat-1', description: 'Tênis', date: '2026-12-06' })
    await deletePreloadedStatement(card, preloaded.id)
    expect((await statement(card.id, '2027-02-01')).totalCents).toBe(3_333)
  })

  it('can still be corrected from the statement like an adjustment', async () => {
    const { card } = await setup()
    const preloaded = await createPreloadedStatement(card, '2027-02-01', 80_000)
    await updateManualTransaction(preloaded.id, { amountCents: 75_000 })
    expect((await statement(card.id, '2027-02-01')).totalCents).toBe(75_000)
  })
})

describe('updateCard / removeCard', () => {
  it('edits name, bank and days', async () => {
    const { card } = await setup()
    const edited = await updateCard(card, { name: ' Cartão C ', bank: '', closingDay: 28, dueDay: 5 })
    expect(edited).toMatchObject({ id: card.id, name: 'Cartão C', bank: null, closingDay: 28, dueDay: 5 })
    await expect(updateCard(card, { name: ' ', closingDay: 1, dueDay: 2 })).rejects.toThrow('Name is required')
    await expect(updateCard(card, { name: 'X', closingDay: 32, dueDay: 2 })).rejects.toThrow('Invalid closing day')
  })

  it('deletes a card with nothing on it', async () => {
    const { card } = await setup()
    expect(await removeCard(card)).toBe('deleted')
    expect(db.fake.tables.accounts?.some((row) => row.id === card.id)).toBe(false)
  })

  it('archives a card with purchases: hidden from the card list, history kept', async () => {
    const { card } = await setup()
    await createCardPurchase(card, { amountCents: 5_000, installments: 1, categoryId: 'cat-1', description: '', date: '2026-12-03' })
    expect(await removeCard(card)).toBe('archived')
    expect(await listCards()).toEqual([])
    expect((await getCard(card.id)).archived).toBe(true)
    expect(await listTransactions({ accountId: card.id })).toHaveLength(1)
  })

  it('archives a card with only a pre-loaded statement', async () => {
    const { card } = await setup()
    await createPreloadedStatement(card, '2027-02-01', 80_000)
    expect(await removeCard(card)).toBe('archived')
    expect(await listTransactions({ accountId: card.id })).toHaveLength(1)
  })
})

describe('payStatement', () => {
  it('is a transfer checking → card: lowers checking, pays the statement, adds no spending', async () => {
    const { checking, card } = await setup()
    await createCardPurchase(card, { amountCents: 9_334, installments: 1, categoryId: 'cat-1', description: '', date: '2026-12-03' })
    const legs = await payStatement(checking, card, '2026-12-01', { amountCents: 9_334, date: '2026-12-12' })

    expect(legs[0]).toMatchObject({ accountId: checking.id, type: 'transfer', amountCents: -9_334, invoiceMonth: null, description: 'Fatura Cartão A dez/2026' })
    expect(legs[1]).toMatchObject({ accountId: card.id, type: 'transfer', amountCents: 9_334, invoiceMonth: '2026-12-01' })
    expect(legs[0]?.transferGroup).toBe(legs[1]?.transferGroup)

    expect(await getBalance(checking)).toBe(90_666)
    expect(await getBalance(card)).toBe(0)
    expect((await statement(card.id, '2026-12-01')).status).toBe('paid')

    // Category totals count the purchase once; the payment is not spending.
    const all = await listTransactions()
    expect(Object.fromEntries(spendingByCategory(all))).toEqual({ 'cat-1': 9_334 })
  })

  it('a partial payment leaves the rest to pay', async () => {
    const { checking, card } = await setup()
    await createCardPurchase(card, { amountCents: 9_334, installments: 1, categoryId: 'cat-1', description: '', date: '2026-12-03' })
    await payStatement(checking, card, '2026-12-01', { amountCents: 4_000 })
    expect(await statement(card.id, '2026-12-01')).toMatchObject({ status: 'partial', remainingCents: 5_334 })
  })

  it('needs checking and a positive amount', async () => {
    const { checking, card } = await setup()
    const box = await createAccount(HOUSEHOLD, { type: 'savings', name: 'Reserva', openingBalanceCents: 0 })
    await expect(payStatement(box, card, '2026-12-01', { amountCents: 1 })).rejects.toThrow('checking account')
    await expect(payStatement(checking, card, '2026-12-01', { amountCents: 0 })).rejects.toThrow('Invalid amount')
  })
})

describe('turning a card off (ADR-061)', () => {
  const values = { name: 'Cartão A', closingDay: 5, dueDay: 12 }

  it('is refused while statements are unpaid or installments are to come, changing nothing', async () => {
    const { card } = await setup()
    await createCardPurchase(card, { amountCents: 10_000, installments: 3, categoryId: 'cat-1', description: '', date: '2026-12-06' })
    const failure = await updateCard(card, { ...values, name: 'Outro', inUse: false }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(CardStillOwedError)
    expect((failure as InstanceType<typeof CardStillOwedError>).pending).toEqual([
      { month: '2027-01-01', remainingCents: 3_334 },
      { month: '2027-02-01', remainingCents: 3_333 },
      { month: '2027-03-01', remainingCents: 3_333 },
    ])
    expect(await getCard(card.id)).toEqual(card)
  })

  it('works once everything is paid, and can be turned on again', async () => {
    const { checking, card } = await setup()
    await createPreloadedStatement(card, '2026-12-01', 5_000)
    await payStatement(checking, card, '2026-12-01', { amountCents: 5_000 })
    const off = await updateCard(card, { ...values, inUse: false })
    expect(off.inUse).toBe(false)
    expect((await listCards()).map((item) => item.id)).toEqual([card.id])
    const on = await updateCard(off, { ...values, inUse: true })
    expect(on.inUse).toBeUndefined()
  })
})

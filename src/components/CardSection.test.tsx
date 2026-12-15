import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Card } from '../data/cards.ts'
import type { Transaction } from '../data/transactions.ts'

const cardsApi = vi.hoisted(() => ({
  CardStillOwedError: class extends Error {},
  listCards: vi.fn(),
  listStatementTransactions: vi.fn(),
  payStatement: vi.fn(),
  reconcileStatement: vi.fn(),
  updateCard: vi.fn(),
  removeCard: vi.fn(),
}))
const accountsApi = vi.hoisted(() => ({ requireCheckingAccount: vi.fn() }))
const listTransactions = vi.hoisted(() => vi.fn())
vi.mock('../data/transactions.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data/transactions.ts')>()),
  listTransactions,
}))
vi.mock('../data/cards.ts', () => cardsApi)
vi.mock('../data/categories.ts', () => ({
  listCategories: () => Promise.resolve([]),
  getCategoryUsage: () => Promise.resolve(new Map()),
}))
vi.mock('../data/accounts.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data/accounts.ts')>()),
  ...accountsApi,
}))

const { default: CardSection } = await import('./CardSection.tsx')
const { NoCheckingAccountError } = await import('../data/accounts.ts')

// Fake values only.
function card(overrides: Partial<Card>): Card {
  return {
    id: 'card-1',
    householdId: 'household-1',
    type: 'card',
    name: 'Cartão A',
    bank: 'Banco X',
    openingBalanceCents: 0,
    openingDate: '2026-12-01',
    goalCents: null,
    closingDay: 5,
    dueDay: 12,
    archived: false,
    ...overrides,
  }
}

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-1',
    householdId: 'household-1',
    accountId: 'card-1',
    date: '2026-11-20',
    competenceMonth: '2026-11-01',
    amountCents: -10_000,
    type: 'expense',
    categoryId: 'cat-1',
    description: 'Compra',
    transferGroup: null,
    monthEntryId: null,
    invoiceMonth: '2026-12-01',
    installmentNumber: 1,
    installmentCount: 1,
    purchaseGroup: 'purchase-1',
    debtId: null,
    createdAt: '2026-11-20T10:00:00Z',
    ...overrides,
  }
}

const CHECKING = { id: 'checking-1', type: 'checking' }
const cardA = card({})
const cardB = card({ id: 'card-2', name: 'Cartão B', bank: null, closingDay: 28, dueDay: 5 })

function renderSection(month = '2026-12-01') {
  return render(
    <MemoryRouter>
      <CardSection month={month} />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  cardsApi.listCards.mockResolvedValue([cardA, cardB])
  cardsApi.listStatementTransactions.mockResolvedValue([
    tx({}),
    tx({ id: 'tx-2', amountCents: -3_334, installmentNumber: 1, installmentCount: 3, purchaseGroup: 'purchase-2' }),
    tx({ id: 'tx-3', accountId: 'card-2', amountCents: -5_000 }),
    tx({ id: 'tx-4', accountId: 'card-2', type: 'transfer', amountCents: 5_000, purchaseGroup: null, categoryId: null }),
  ])
  cardsApi.payStatement.mockResolvedValue([])
  cardsApi.reconcileStatement.mockResolvedValue(null)
  accountsApi.requireCheckingAccount.mockResolvedValue(CHECKING)
  listTransactions.mockResolvedValue([])
  cardsApi.updateCard.mockResolvedValue({})
})

describe('CardSection (Mês → Cartões)', () => {
  it("shows each card's statement due that month, its total and paid status", async () => {
    renderSection()
    expect(cardsApi.listStatementTransactions).toHaveBeenCalledWith('2026-12-01')
    const a = within(await screen.findByRole('region', { name: 'Cartão A' }))
    expect(a.getByLabelText('Fatura do mês · vence 12/12: R$ 133,34')).toBeInTheDocument()
    expect(a.getByText(/vence 12\/12 · fecha 05\/12/)).toBeInTheDocument()
    expect(a.getByRole('button', { name: 'Pagar fatura' })).toBeInTheDocument()
    expect(a.getByRole('link', { name: 'Ver compras de Cartão A' })).toHaveAttribute('href', '/contas/cartoes/card-1?fatura=2026-12')

    const b = within(screen.getByRole('region', { name: 'Cartão B' }))
    expect(b.getByLabelText('Fatura do mês · vence 05/12: R$ 50,00')).toBeInTheDocument()
    expect(b.getByText('✓ Paga')).toBeInTheDocument()
    expect(b.queryByRole('button', { name: 'Pagar fatura' })).not.toBeInTheDocument()

    const summary = within(screen.getByRole('group', { name: 'Faturas de dez/2026' }))
    expect(summary.getByLabelText('Faturas de dez/2026: R$ 183,34')).toBeInTheDocument()
    expect(summary.getByLabelText('Falta pagar: R$ 133,34')).toBeInTheDocument()
  })

  it('shows R$ 0,00 and "Sem registro" for a card with nothing on that statement', async () => {
    cardsApi.listStatementTransactions.mockResolvedValue([tx({})])
    renderSection()
    const b = within(await screen.findByRole('region', { name: 'Cartão B' }))
    expect(b.getByLabelText('Fatura do mês · vence 05/12: R$ 0,00')).toBeInTheDocument()
    expect(b.getByText('Sem registro')).toBeInTheDocument()
  })

  it('hides a card out of use when the month has nothing on it (ADR-061)', async () => {
    cardsApi.listCards.mockResolvedValue([cardA, { ...cardB, inUse: false }])
    cardsApi.listStatementTransactions.mockResolvedValue([tx({})])
    renderSection()
    expect(await screen.findByRole('region', { name: 'Cartão A' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Cartão B' })).not.toBeInTheDocument()
  })

  it('has no "Lançar compra": purchases go through "+ Gasto"', async () => {
    renderSection()
    await screen.findByRole('region', { name: 'Cartão A' })
    expect(screen.queryByRole('button', { name: /Lançar compra/ })).not.toBeInTheDocument()
  })

  it('"Pagar fatura" pays what is left from checking', async () => {
    renderSection()
    const a = within(await screen.findByRole('region', { name: 'Cartão A' }))
    fireEvent.click(a.getByRole('button', { name: 'Pagar fatura' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Pagar fatura Cartão A · dez/2026' }))
    expect(sheet.getByLabelText('Valor do pagamento')).toHaveValue('R$ 133,34')
    expect(sheet.getByText(/Não conta como gasto/)).toBeInTheDocument()
    fireEvent.click(sheet.getByRole('button', { name: 'Pagar fatura' }))
    await waitFor(() =>
      expect(cardsApi.payStatement).toHaveBeenCalledWith(CHECKING, cardA, '2026-12-01', { amountCents: 13_334 }),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(cardsApi.listStatementTransactions).toHaveBeenCalledTimes(2)
  })

  it('refuses a payment above what is left, and asks for checking when there is none', async () => {
    accountsApi.requireCheckingAccount.mockRejectedValue(new NoCheckingAccountError())
    renderSection()
    const a = within(await screen.findByRole('region', { name: 'Cartão A' }))
    fireEvent.click(a.getByRole('button', { name: 'Pagar fatura' }))
    const sheet = within(screen.getByRole('dialog'))
    fireEvent.change(sheet.getByLabelText('Valor do pagamento'), { target: { value: '200,00' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Pagar fatura' }))
    expect(sheet.getByRole('alert')).toHaveTextContent('O pagamento passa do que falta (R$ 133,34).')
    fireEvent.change(sheet.getByLabelText('Valor do pagamento'), { target: { value: '100,00' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Pagar fatura' }))
    expect(await sheet.findByRole('alert')).toHaveTextContent('Cadastre a conta corrente em Contas para pagar a fatura.')
    expect(cardsApi.payStatement).not.toHaveBeenCalled()
  })

  it('"Informar fatura real" shows the difference and saves the real amount', async () => {
    renderSection()
    const a = within(await screen.findByRole('region', { name: 'Cartão A' }))
    fireEvent.click(a.getByRole('button', { name: 'Informar fatura real' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Fatura real de dez/2026' }))
    expect(sheet.getByText('No app: R$ 133,34')).toBeInTheDocument()
    fireEvent.change(sheet.getByLabelText('Valor da fatura no banco'), { target: { value: '140,00' } })
    expect(sheet.getByText('Diferença de R$ 6,66 vai como não identificado no cartão.')).toBeInTheDocument()
    fireEvent.click(sheet.getByRole('button', { name: 'Conferir' }))
    await waitFor(() => expect(cardsApi.reconcileStatement).toHaveBeenCalledWith(cardA, '2026-12-01', 14_000))
  })

  it('points to Contas when there is no card', async () => {
    cardsApi.listCards.mockResolvedValue([])
    renderSection()
    expect(await screen.findByText('Nenhum cartão ainda.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Cadastrar em Contas' })).toHaveAttribute('href', '/contas')
  })

  it('shows a load error with retry', async () => {
    cardsApi.listCards.mockRejectedValueOnce(new Error('boom'))
    renderSection()
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar os cartões.')
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('region', { name: 'Cartão A' })).toBeInTheDocument()
  })

  it('"Editar" on a card opens the form prefilled and saves the change', async () => {
    renderSection()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Cartão B' }))
    await waitFor(() => expect(listTransactions).toHaveBeenCalledWith({ accountId: 'card-2' }))
    const sheet = within(await screen.findByRole('dialog', { name: 'Editar cartão' }))
    expect(sheet.getByLabelText('Nome do cartão')).toHaveValue('Cartão B')
    expect(sheet.getByLabelText('Banco')).toHaveValue('')
    expect(sheet.getByLabelText('Dia do fechamento')).toHaveValue('28')
    expect(sheet.getByLabelText('Dia do vencimento')).toHaveValue('5')
    fireEvent.click(sheet.getByRole('button', { name: 'Excluir' }))
    // No transaction at all on this card: a real delete.
    expect(sheet.getByText('O cartão é excluído.')).toBeInTheDocument()
    fireEvent.change(sheet.getByLabelText('Nome do cartão'), { target: { value: 'Cartão C' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(cardsApi.updateCard).toHaveBeenCalledWith(cardB, { name: 'Cartão C', bank: '', closingDay: 28, dueDay: 5 }),
    )
  })
})

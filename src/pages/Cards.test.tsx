import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Card } from '../data/cards.ts'
import type { Transaction } from '../data/transactions.ts'

const cardsApi = vi.hoisted(() => ({
  CardStillOwedError: class extends Error {},

  getCard: vi.fn(),
  listCards: vi.fn(),
  getCardPurchase: vi.fn(),
  updateCardPurchase: vi.fn(),
  deleteCardPurchase: vi.fn(),
  reconcileStatement: vi.fn(),
  payStatement: vi.fn(),
  createPreloadedStatement: vi.fn(),
  updatePreloadedStatement: vi.fn(),
  deletePreloadedStatement: vi.fn(),
  updateCard: vi.fn(),
  removeCard: vi.fn(),
  PreloadedStatementExistsError: class PreloadedStatementExistsError extends Error {},
}))
const txApi = vi.hoisted(() => ({
  listTransactions: vi.fn(),
  updateManualTransaction: vi.fn(),
  deleteManualTransaction: vi.fn(),
  // Fixed "today": the Jan/2027 statement is open, Dec/2026 closed on 05/12.
  localDate: () => '2026-12-09',
}))
const accountsApi = vi.hoisted(() => ({ requireCheckingAccount: vi.fn() }))
const listCategories = vi.fn()
vi.mock('../data/cards.ts', () => cardsApi)
vi.mock('../data/transactions.ts', () => txApi)
vi.mock('../data/categories.ts', () => ({
  listCategories: () => listCategories(),
  getCategoryUsage: () => Promise.resolve(new Map()),
}))
vi.mock('../data/accounts.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data/accounts.ts')>()),
  ...accountsApi,
}))

const { default: Cards } = await import('./Cards.tsx')

// Fake values only. Closes on the 5th, due on the 12th.
const CARD: Card = {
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
}
const CHECKING = { id: 'checking-1', type: 'checking' }

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-1',
    householdId: 'household-1',
    accountId: 'card-1',
    date: '2026-12-03',
    competenceMonth: '2026-12-01',
    amountCents: -5_000,
    type: 'expense',
    categoryId: 'cat-1',
    description: 'Farmácia',
    transferGroup: null,
    monthEntryId: null,
    invoiceMonth: '2026-12-01',
    installmentNumber: 1,
    installmentCount: 1,
    purchaseGroup: 'purchase-1',
    debtId: null,
    createdAt: '2026-12-03T10:00:00Z',
    ...overrides,
  }
}

const installment = (number: number, month: string, amountCents: number) =>
  tx({
    id: `inst-${number}`,
    date: '2026-12-06',
    description: 'Tênis',
    invoiceMonth: month,
    amountCents,
    installmentNumber: number,
    installmentCount: 3,
    purchaseGroup: 'purchase-2',
  })

const TRANSACTIONS = [
  tx({}),
  tx({ id: 'adj-1', type: 'adjustment', amountCents: -666, description: null, categoryId: null, purchaseGroup: null, installmentNumber: null, installmentCount: null }),
  installment(1, '2027-01-01', -3_334),
  installment(2, '2027-02-01', -3_333),
  installment(3, '2027-03-01', -3_333),
]

function renderAt(path = '/contas/cartoes/card-1') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/contas" element={<h1>Página Contas</h1>} />
        <Route path="/contas/cartoes/:id" element={<Cards />} />
      </Routes>
    </MemoryRouter>,
  )
}

function timeline() {
  return within(screen.getByRole('group', { name: 'Faturas' }))
}

beforeEach(() => {
  vi.clearAllMocks()
  cardsApi.getCard.mockResolvedValue(CARD)
  txApi.listTransactions.mockResolvedValue(TRANSACTIONS)
  accountsApi.requireCheckingAccount.mockResolvedValue(CHECKING)
  listCategories.mockResolvedValue([
    { id: 'cat-1', householdId: 'household-1', name: 'Farmácia', icon: null, archived: false },
    { id: 'cat-2', householdId: 'household-1', name: 'Compras online', icon: null, archived: false },
  ])
  for (const [name, fn] of Object.entries(cardsApi)) {
    if (name !== 'getCard' && name !== 'PreloadedStatementExistsError' && name !== 'CardStillOwedError') (fn as ReturnType<typeof vi.fn>).mockResolvedValue({})
  }
  cardsApi.listCards.mockResolvedValue([CARD])
  cardsApi.getCardPurchase.mockResolvedValue({
    purchaseGroup: 'purchase-2',
    accountId: 'card-1',
    date: '2026-12-06',
    totalCents: 10_000,
    installments: 3,
    categoryId: 'cat-1',
    description: 'Tênis',
    transactions: [],
  })
})

describe('Cards (card statements)', () => {
  it('"Lançar compra" opens "+ Gasto" with this card chosen', async () => {
    renderAt()
    fireEvent.click(await screen.findByRole('button', { name: 'Lançar compra' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Novo gasto' }))
    await waitFor(() => expect(sheet.getByRole('button', { name: 'Cartão A' })).toHaveAttribute('aria-pressed', 'true'))
    expect(sheet.getByRole('group', { name: 'Parcelas' })).toBeInTheDocument()
  })

  it('shows the timeline with committed installments and opens the closed statement still to pay', async () => {
    renderAt()
    expect(await screen.findByRole('heading', { name: 'Cartão A' })).toBeInTheDocument()
    expect(screen.getByText('Banco X · Fecha dia 5 · vence dia 12')).toBeInTheDocument()
    expect(txApi.listTransactions).toHaveBeenCalledWith({ accountId: 'card-1' })
    expect(timeline().getAllByRole('button').map((button) => button.textContent)).toEqual([
      'dez/2026 · R$ 56,66',
      'jan/2027 · R$ 33,34',
      'fev/2027 · R$ 33,33',
      'mar/2027 · R$ 33,33',
    ])
    expect(timeline().getByRole('button', { name: 'dez/2026 · R$ 56,66' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('• A pagar')).toBeInTheDocument()
    const entries = within(screen.getByRole('list', { name: 'Lançamentos da fatura de dez/2026' }))
    expect(entries.getByText('Farmácia')).toBeInTheDocument()
    expect(entries.getAllByText('Não identificado no cartão')).toHaveLength(1)
  })

  it('selecting another statement shows its installments', async () => {
    renderAt()
    fireEvent.click(await screen.findByRole('button', { name: 'fev/2027 · R$ 33,33' }))
    const entries = within(screen.getByRole('list', { name: 'Lançamentos da fatura de fev/2027' }))
    expect(entries.getByText('Tênis')).toBeInTheDocument()
    expect(entries.getByText('· parcela 2/3')).toBeInTheDocument()
  })

  it('opens the statement named in "?fatura=" (from the Mês screen)', async () => {
    renderAt('/contas/cartoes/card-1?fatura=2027-03')
    expect(await screen.findByRole('button', { name: 'mar/2027 · R$ 33,33' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('pays the selected statement from checking', async () => {
    renderAt()
    fireEvent.click(await screen.findByRole('button', { name: 'Pagar fatura' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Pagar fatura Cartão A · dez/2026' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Pagar fatura' }))
    await waitFor(() =>
      expect(cardsApi.payStatement).toHaveBeenCalledWith(CHECKING, CARD, '2026-12-01', { amountCents: 5_666 }),
    )
    await waitFor(() => expect(txApi.listTransactions).toHaveBeenCalledTimes(2))
  })

  it('"Informar fatura real" records the real amount of the selected statement', async () => {
    renderAt()
    fireEvent.click(await screen.findByRole('button', { name: 'jan/2027 · R$ 33,34' }))
    fireEvent.click(screen.getByRole('button', { name: 'Informar fatura real' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Fatura real de jan/2027' }))
    fireEvent.change(sheet.getByLabelText('Valor da fatura no banco'), { target: { value: '50,00' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Conferir' }))
    await waitFor(() => expect(cardsApi.reconcileStatement).toHaveBeenCalledWith(CARD, '2027-01-01', 5_000))
  })

  it('"Pagar fatura" says it leaves checking and is not spending', async () => {
    renderAt()
    fireEvent.click(await screen.findByRole('button', { name: 'Pagar fatura' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Pagar fatura Cartão A · dez/2026' }))
    expect(sheet.getByText('Sai da conta corrente. Não conta como gasto: as compras já foram contadas.')).toBeInTheDocument()
  })

  describe('Faturas já existentes', () => {
    const PRELOADED = tx({
      id: 'pre-1',
      type: 'preloaded_statement',
      date: '2027-02-05',
      amountCents: -80_000,
      invoiceMonth: '2027-02-01',
      categoryId: null,
      description: null,
      purchaseGroup: null,
      installmentNumber: null,
      installmentCount: null,
    })

    it('a pre-loaded amount is summed with installments and shown as "Parcelas anteriores"', async () => {
      txApi.listTransactions.mockResolvedValue([...TRANSACTIONS, PRELOADED])
      renderAt()
      const section = within(await screen.findByRole('region', { name: 'Faturas já existentes' }))
      expect(section.getByRole('button', { name: 'Editar fatura já existente de fev/2027, R$ 800,00' })).toBeInTheDocument()
      // R$ 800,00 pre-loaded + R$ 33,33 installment 2/3.
      fireEvent.click(timeline().getByRole('button', { name: 'fev/2027 · R$ 833,33' }))
      const entries = within(screen.getByRole('list', { name: 'Lançamentos da fatura de fev/2027' }))
      expect(entries.getByText('Parcelas anteriores')).toBeInTheDocument()
      expect(entries.getByText('Tênis')).toBeInTheDocument()
      expect(screen.getByLabelText('Fatura de fev/2027: R$ 833,33')).toBeInTheDocument()
    })

    it('adds a pre-loaded amount for any month with the pt-BR month picker', async () => {
      txApi.listTransactions.mockResolvedValue([])
      renderAt()
      const section = within(await screen.findByRole('region', { name: 'Faturas já existentes' }))
      expect(section.getByText('Nenhuma fatura já existente.')).toBeInTheDocument()
      fireEvent.click(section.getByRole('button', { name: 'Adicionar fatura' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Nova fatura já existente' }))
      const picker = sheet.getByLabelText('Mês da fatura')
      expect(within(picker).getByRole('option', { name: 'abr/2027' })).toBeInTheDocument()
      fireEvent.change(picker, { target: { value: '2027-04-01' } })
      fireEvent.change(sheet.getByLabelText('Valor da fatura'), { target: { value: '800,00' } })
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() => expect(cardsApi.createPreloadedStatement).toHaveBeenCalledWith(CARD, '2027-04-01', 80_000))
    })

    it('refuses a second pre-loaded amount for the same month', async () => {
      txApi.listTransactions.mockResolvedValue([PRELOADED])
      renderAt()
      fireEvent.click(await screen.findByRole('button', { name: 'Adicionar fatura' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Nova fatura já existente' }))
      fireEvent.change(sheet.getByLabelText('Mês da fatura'), { target: { value: '2027-02-01' } })
      fireEvent.change(sheet.getByLabelText('Valor da fatura'), { target: { value: '10,00' } })
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      expect(sheet.getByText('Este cartão já tem uma fatura lançada neste mês. Edite a que existe.')).toBeInTheDocument()
      expect(cardsApi.createPreloadedStatement).not.toHaveBeenCalled()
    })

    it('edits and deletes a pre-loaded amount, from the section or the statement', async () => {
      txApi.listTransactions.mockResolvedValue([PRELOADED])
      renderAt()
      fireEvent.click(await screen.findByRole('button', { name: 'Editar fatura já existente de fev/2027, R$ 800,00' }))
      let sheet = within(screen.getByRole('dialog', { name: 'Editar fatura já existente' }))
      expect(sheet.getByLabelText('Mês da fatura')).toHaveValue('2027-02-01')
      expect(sheet.getByLabelText('Valor da fatura')).toHaveValue('R$ 800,00')
      fireEvent.change(sheet.getByLabelText('Mês da fatura'), { target: { value: '2027-03-01' } })
      fireEvent.change(sheet.getByLabelText('Valor da fatura'), { target: { value: '750,00' } })
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() =>
        expect(cardsApi.updatePreloadedStatement).toHaveBeenCalledWith(CARD, 'pre-1', { invoiceMonth: '2027-03-01', amountCents: 75_000 }),
      )
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

      fireEvent.click(timeline().getByRole('button', { name: 'fev/2027 · R$ 800,00' }))
      fireEvent.click(screen.getByRole('button', { name: /Editar Parcelas anteriores/ }))
      sheet = within(screen.getByRole('dialog', { name: 'Editar fatura já existente' }))
      fireEvent.click(sheet.getByRole('button', { name: 'Excluir' }))
      expect(sheet.getByText('O valor sai da fatura deste mês.')).toBeInTheDocument()
      fireEvent.click(within(sheet.getByRole('group', { name: 'Confirmar exclusão' })).getByRole('button', { name: 'Excluir' }))
      await waitFor(() => expect(cardsApi.deletePreloadedStatement).toHaveBeenCalledWith(CARD, 'pre-1'))
    })
  })

  describe('Editar cartão', () => {
    it('"Editar" on the card header opens the form prefilled', async () => {
      renderAt()
      const button = await screen.findByRole('button', { name: 'Editar Cartão A' })
      expect(button).toHaveTextContent('Editar')
      fireEvent.click(button)
      const sheet = within(screen.getByRole('dialog', { name: 'Editar cartão' }))
      expect(sheet.getByLabelText('Nome do cartão')).toHaveValue('Cartão A')
      expect(sheet.getByLabelText('Banco')).toHaveValue('Banco X')
      expect(sheet.getByLabelText('Dia do fechamento')).toHaveValue('5')
      expect(sheet.getByLabelText('Dia do vencimento')).toHaveValue('12')
      expect(sheet.getByRole('button', { name: 'Excluir' })).toBeInTheDocument()
    })

    it('edits name, bank and days', async () => {
      renderAt()
      fireEvent.click(await screen.findByRole('button', { name: 'Editar Cartão A' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Editar cartão' }))
      const name = sheet.getByLabelText('Nome do cartão')
      expect(name).toHaveValue('Cartão A')
      expect(name).toHaveAttribute('placeholder', 'Ex.: Santander Rafael')
      expect(sheet.getByText('Só para você reconhecer o cartão.')).toBeInTheDocument()
      expect(sheet.getByLabelText('Dia do fechamento')).toHaveValue('5')
      fireEvent.change(name, { target: { value: 'Cartão B' } })
      fireEvent.change(sheet.getByLabelText('Dia do vencimento'), { target: { value: '15' } })
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() =>
        expect(cardsApi.updateCard).toHaveBeenCalledWith(CARD, { name: 'Cartão B', bank: 'Banco X', closingDay: 5, dueDay: 15 }),
      )
    })

    it('a card with purchases is archived, not deleted, and the page goes back to Contas', async () => {
      cardsApi.removeCard.mockResolvedValue('archived')
      renderAt()
      fireEvent.click(await screen.findByRole('button', { name: 'Editar Cartão A' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Editar cartão' }))
      fireEvent.click(sheet.getByRole('button', { name: 'Excluir' }))
      expect(sheet.getByText(/O cartão tem lançamentos, então é arquivado/)).toBeInTheDocument()
      fireEvent.click(within(sheet.getByRole('group', { name: 'Confirmar exclusão' })).getByRole('button', { name: 'Excluir' }))
      await waitFor(() => expect(cardsApi.removeCard).toHaveBeenCalledWith(CARD))
      expect(await screen.findByRole('heading', { name: 'Página Contas' })).toBeInTheDocument()
    })

    it('a card with nothing on it is deleted', async () => {
      txApi.listTransactions.mockResolvedValue([])
      cardsApi.removeCard.mockResolvedValue('deleted')
      renderAt()
      fireEvent.click(await screen.findByRole('button', { name: 'Editar Cartão A' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Editar cartão' }))
      fireEvent.click(sheet.getByRole('button', { name: 'Excluir' }))
      expect(sheet.getByText('O cartão é excluído.')).toBeInTheDocument()
      fireEvent.click(within(sheet.getByRole('group', { name: 'Confirmar exclusão' })).getByRole('button', { name: 'Excluir' }))
      await waitFor(() => expect(cardsApi.removeCard).toHaveBeenCalledWith(CARD))
    })

    it('an archived card says so and cannot be edited', async () => {
      cardsApi.getCard.mockResolvedValue({ ...CARD, archived: true })
      renderAt()
      expect(await screen.findByText(/Cartão arquivado/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Editar Cartão A' })).not.toBeInTheDocument()
    })
  })

  it('a purchase opens as a whole: edit every installment', async () => {
    renderAt()
    fireEvent.click(await screen.findByRole('button', { name: 'jan/2027 · R$ 33,34' }))
    fireEvent.click(screen.getByRole('button', { name: /Editar Tênis/ }))
    await waitFor(() => expect(cardsApi.getCardPurchase).toHaveBeenCalledWith('purchase-2'))
    const sheet = within(await screen.findByRole('dialog', { name: 'Editar compra' }))
    expect(sheet.getByLabelText('Valor total')).toHaveValue('R$ 100,00')
    expect(within(sheet.getByRole('group', { name: 'Parcelas' })).getByRole('button', { name: '3x' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(sheet.getByRole('group', { name: 'Parcelas' })).getByRole('button', { name: '2x' }))
    fireEvent.click(await sheet.findByRole('button', { name: 'Compras online' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(cardsApi.updateCardPurchase).toHaveBeenCalledWith(CARD, 'purchase-2', {
        amountCents: 10_000,
        installments: 2,
        categoryId: 'cat-2',
        description: 'Tênis',
        date: '2026-12-06',
      }),
    )
  })

  it('a purchase is deleted with all its installments after confirmation', async () => {
    renderAt()
    fireEvent.click(await screen.findByRole('button', { name: 'jan/2027 · R$ 33,34' }))
    fireEvent.click(screen.getByRole('button', { name: /Editar Tênis/ }))
    const sheet = within(await screen.findByRole('dialog', { name: 'Editar compra' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Excluir' }))
    expect(sheet.getByText('As 3 parcelas saem das faturas.')).toBeInTheDocument()
    fireEvent.click(within(sheet.getByRole('group', { name: 'Confirmar exclusão' })).getByRole('button', { name: 'Excluir' }))
    await waitFor(() => expect(cardsApi.deleteCardPurchase).toHaveBeenCalledWith('purchase-2'))
  })

  it('a card adjustment opens the statement sheet with card wording', async () => {
    renderAt()
    fireEvent.click(await screen.findByRole('button', { name: /Editar Não identificado no cartão/ }))
    const sheet = within(screen.getByRole('dialog', { name: 'Editar não identificado' }))
    expect(sheet.getByText('Aumenta a fatura.')).toBeInTheDocument()
    fireEvent.click(sheet.getByRole('button', { name: 'Excluir' }))
    fireEvent.click(within(sheet.getByRole('group', { name: 'Confirmar exclusão' })).getByRole('button', { name: 'Excluir' }))
    await waitFor(() => expect(txApi.deleteManualTransaction).toHaveBeenCalledWith('adj-1'))
  })

  it('shows a load error with retry', async () => {
    cardsApi.getCard.mockRejectedValueOnce(new Error('boom'))
    renderAt()
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o cartão.')
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('heading', { name: 'Cartão A' })).toBeInTheDocument()
  })
})

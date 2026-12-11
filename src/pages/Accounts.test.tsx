import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../data/accounts.ts'
import type { Transaction } from '../data/transactions.ts'
import { addMonths, currentMonth, monthLabel } from '../domain/month.ts'

const accountsApi = vi.hoisted(() => ({ listAccounts: vi.fn(), createAccount: vi.fn(), updateAccount: vi.fn() }))
const txApi = vi.hoisted(() => ({
  listMovements: vi.fn(),
  listTransactions: vi.fn(),
  deposit: vi.fn(),
  recordYield: vi.fn(),
  withdraw: vi.fn(),
  reconcile: vi.fn(),
  updateManualTransaction: vi.fn(),
  deleteManualTransaction: vi.fn(),
  localDate: () => '2026-12-09',
}))
const cardsApi = vi.hoisted(() => ({
  createCard: vi.fn(),
  updateCard: vi.fn(),
  removeCard: vi.fn(),
  isCard: (account: { type: string; closingDay: number | null; dueDay: number | null }) =>
    account.type === 'card' && account.closingDay !== null && account.dueDay !== null,
}))
vi.mock('../data/cards.ts', () => cardsApi)
const getCurrentHousehold = vi.fn()
const listCategories = vi.fn()
vi.mock('../data/categories.ts', () => ({ listCategories: () => listCategories() }))
vi.mock('../data/accounts.ts', () => accountsApi)
vi.mock('../data/transactions.ts', () => txApi)
vi.mock('../data/household.ts', () => ({ getCurrentHousehold: () => getCurrentHousehold() }))

const getIncomeProfile = vi.fn()
vi.mock('../data/profile.ts', () => ({ getIncomeProfile: () => getIncomeProfile() }))

const { default: Accounts } = await import('./Accounts.tsx')

const renderAccounts = (path = '/contas') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Accounts />
    </MemoryRouter>,
  )

// Fake values only.
const household = { id: 'household-1', name: 'Casa' }

function account(overrides: Partial<Account>): Account {
  return {
    id: 'checking-1',
    householdId: household.id,
    type: 'checking',
    name: 'Conta corrente',
    bank: 'Banco X',
    openingBalanceCents: 100_000,
    openingDate: '2026-12-01',
    goalCents: null,
    closingDay: null,
    dueDay: null,
    archived: false,
    ...overrides,
  }
}

function transaction(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-1',
    householdId: household.id,
    accountId: 'checking-1',
    date: '2026-12-05',
    competenceMonth: '2026-12-01',
    amountCents: 50_000,
    type: 'income',
    categoryId: null,
    description: 'Pró-labore',
    transferGroup: null,
    monthEntryId: 'entry-1',
    invoiceMonth: null,
    installmentNumber: null,
    installmentCount: null,
    purchaseGroup: null,
    debtId: null,
    createdAt: '2026-12-05T10:00:00Z',
    ...overrides,
  }
}

const checking = account({})
const box = account({ id: 'box-1', type: 'savings', name: 'Reserva', bank: 'Banco Y', openingBalanceCents: 20_000, goalCents: 100_000 })

function setData(accounts: Account[], movements: { accountId: string; amountCents: number }[] = [], statement: Transaction[] = []) {
  accountsApi.listAccounts.mockResolvedValue(accounts)
  txApi.listMovements.mockResolvedValue(movements)
  txApi.listTransactions.mockImplementation(async (filter: { accountId: string; from?: string }) =>
    filter.from ? statement : [],
  )
}

/** Opens "Ver extrato (N)" of one account. */
async function expand(name: string) {
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^Ver extrato \\(\\d+\\) · ${name}$`) }))
}

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  accountsApi.updateAccount.mockResolvedValue({})
  getCurrentHousehold.mockResolvedValue(household)
  getIncomeProfile.mockResolvedValue(null)
  listCategories.mockResolvedValue([
    { id: 'cat-1', householdId: household.id, name: 'Supermercado', icon: null, archived: false },
    { id: 'cat-2', householdId: household.id, name: 'Farmácia', icon: null, archived: false },
  ])
  for (const fn of [
    accountsApi.createAccount,
    cardsApi.createCard,
    txApi.deposit,
    txApi.recordYield,
    txApi.withdraw,
    txApi.reconcile,
    txApi.updateManualTransaction,
    txApi.deleteManualTransaction,
  ]) {
    fn.mockResolvedValue({})
  }
  setData([checking, box], [
    { accountId: 'checking-1', amountCents: 50_000 },
    { accountId: 'checking-1', amountCents: -8_500 },
    { accountId: 'box-1', amountCents: 5_000 },
  ])
})

describe('Accounts', () => {
  it('shows the checking balance (opening + transactions) and this month statement', async () => {
    setData(
      [checking, box],
      [{ accountId: 'checking-1', amountCents: 50_000 }, { accountId: 'checking-1', amountCents: -8_500 }],
      [
        transaction({}),
        transaction({ id: 'tx-2', type: 'adjustment', amountCents: -8_500, description: null, monthEntryId: null }),
      ],
    )
    renderAccounts()
    const card = within(await screen.findByRole('region', { name: 'Conta corrente' }))
    expect(card.getByLabelText('Saldo: R$ 1.415,00')).toBeInTheDocument()
    expect(card.getByText('Banco X')).toBeInTheDocument()

    await expand('Conta corrente')
    const month = currentMonth()
    expect(txApi.listTransactions).toHaveBeenCalledWith({ accountId: 'checking-1', from: month, before: addMonths(month, 1) })
    const statement = within(card.getByRole('list', { name: `Extrato de ${monthLabel(month)}` }))
    expect(statement.getByText('Pró-labore')).toBeInTheDocument()
    const adjustment = statement.getAllByRole('listitem')[1]!
    expect(within(adjustment).getAllByText('Não identificado')).toHaveLength(2)
    expect(within(adjustment).getByText('−R$ 85,00')).toBeInTheDocument()
  })

  it('shows each savings box with bank, balance and goal', async () => {
    renderAccounts()
    const card = within(await screen.findByRole('region', { name: 'Reserva' }))
    expect(card.getByText('Banco Y')).toBeInTheDocument()
    expect(card.getByLabelText('Saldo: R$ 250,00')).toBeInTheDocument()
    expect(card.getByRole('progressbar', { name: 'Meta R$ 1.000,00' })).toHaveAttribute('aria-valuetext', '25%')
    expect(card.getByText('Faltam R$ 750,00')).toBeInTheDocument()
  })

  it('shows empty states and creates the checking account', async () => {
    setData([])
    renderAccounts()
    expect(await screen.findByText('Nenhuma conta corrente ainda.')).toBeInTheDocument()
    expect(screen.getByText('Nenhuma caixinha ainda.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar conta corrente' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Nova conta corrente' }))
    expect(sheet.getByLabelText('Nome')).toHaveValue('Conta corrente')
    fireEvent.change(sheet.getByLabelText('Saldo inicial'), { target: { value: '5000' } })
    fireEvent.click(sheet.getByLabelText('Saldo negativo'))
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(accountsApi.createAccount).toHaveBeenCalledWith(household.id, {
        type: 'checking',
        name: 'Conta corrente',
        bank: '',
        openingBalanceCents: -5_000,
        goalCents: null,
      }),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(accountsApi.listAccounts).toHaveBeenCalledTimes(2)
  })

  it('creates a savings box with a goal', async () => {
    renderAccounts()
    fireEvent.click(await screen.findByRole('button', { name: 'Nova caixinha' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Nova caixinha' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    expect(sheet.getByText('Informe o nome.')).toBeInTheDocument()
    expect(sheet.queryByLabelText('Saldo negativo')).not.toBeInTheDocument()

    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Viagem' } })
    fireEvent.change(sheet.getByLabelText('Banco'), { target: { value: 'Banco Z' } })
    fireEvent.change(sheet.getByLabelText('Meta'), { target: { value: '300000' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(accountsApi.createAccount).toHaveBeenCalledWith(household.id, {
        type: 'savings',
        name: 'Viagem',
        bank: 'Banco Z',
        openingBalanceCents: 0,
        goalCents: 300_000,
      }),
    )
  })

  it('"Conferir saldo" records the difference to the real balance', async () => {
    renderAccounts()
    fireEvent.click(await screen.findByRole('button', { name: 'Conferir saldo' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Conferir saldo' }))
    expect(sheet.getByText('Saldo no app: R$ 1.415,00')).toBeInTheDocument()
    fireEvent.change(sheet.getByLabelText('Saldo real no banco'), { target: { value: '140000' } })
    expect(sheet.getByText('Diferença de −R$ 15,00 vai como não identificado.')).toBeInTheDocument()
    fireEvent.click(sheet.getByRole('button', { name: 'Conferir' }))
    await waitFor(() => expect(txApi.reconcile).toHaveBeenCalledWith('checking-1', 140_000))
  })

  describe('Conta PJ (ADR-031)', () => {
    const business = account({ id: 'business-1', type: 'business', name: 'Conta PJ', bank: 'Banco PJ', openingBalanceCents: 300_000 })

    it('comes last, with its balance and this month statement', async () => {
      setData([checking, business], [
        { accountId: 'business-1', amountCents: 1_000_000 },
        { accountId: 'business-1', amountCents: -400_000 },
      ])
      txApi.listTransactions.mockImplementation(async (filter: { accountId: string; from?: string }) =>
        filter.accountId === 'business-1' && filter.from
          ? [
              transaction({ id: 'pj-1', accountId: 'business-1', amountCents: 1_000_000, description: 'Cliente A' }),
              transaction({
                id: 'pj-2',
                accountId: 'business-1',
                type: 'transfer',
                amountCents: -400_000,
                description: 'Distribuição de lucro',
                transferGroup: 'group-1',
                monthEntryId: null,
              }),
            ]
          : [],
      )
      renderAccounts()
      const card = within(await screen.findByRole('region', { name: 'Conta PJ' }))
      expect(card.getByLabelText('Conta PJ · Saldo: R$ 9.000,00')).toBeInTheDocument()
      const order = ['Conta corrente', 'Cartões', 'Caixinhas', 'Conta PJ'].map((name) => screen.getByRole('region', { name }))
      order.slice(1).forEach((region, index) => {
        expect(order[index]!.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      })
      await expand('Conta PJ')
      const statement = within(card.getByRole('list', { name: `Conta PJ · Extrato de ${monthLabel(currentMonth())}` }))
      expect(statement.getByText('Cliente A')).toBeInTheDocument()
      expect(statement.getByText('Transferência enviada')).toBeInTheDocument()
      expect(statement.getByText('· Distribuição de lucro')).toBeInTheDocument()
    })

    it('is created with the current bank balance', async () => {
      renderAccounts()
      expect(await screen.findByText('Nenhuma Conta PJ ainda.')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Cadastrar Conta PJ' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Nova Conta PJ' }))
      expect(sheet.getByLabelText('Nome')).toHaveValue('Conta PJ')
      fireEvent.change(sheet.getByLabelText('Saldo atual no banco'), { target: { value: '250000' } })
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() =>
        expect(accountsApi.createAccount).toHaveBeenCalledWith(household.id, {
          type: 'business',
          name: 'Conta PJ',
          bank: '',
          openingBalanceCents: 250_000,
          goalCents: null,
        }),
      )
    })

    it('"Conferir saldo" reconciles the Conta PJ', async () => {
      setData([checking, business])
      renderAccounts()
      fireEvent.click(await screen.findByRole('button', { name: 'Conferir saldo da Conta PJ' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Conferir saldo' }))
      expect(sheet.getByText('Saldo no app: R$ 3.000,00')).toBeInTheDocument()
      fireEvent.change(sheet.getByLabelText('Saldo real no banco'), { target: { value: '310000' } })
      fireEvent.click(sheet.getByRole('button', { name: 'Conferir' }))
      await waitFor(() => expect(txApi.reconcile).toHaveBeenCalledWith('business-1', 310_000))
    })
  })

  it('opens a savings box, lists its movements and deposits from checking', async () => {
    txApi.listTransactions.mockImplementation(async (filter: { accountId: string; from?: string }) =>
      filter.accountId === 'box-1'
        ? [
            transaction({ id: 'w', accountId: 'box-1', type: 'withdrawal', amountCents: -1_000, description: 'Conserto' }),
            transaction({ id: 'd', accountId: 'box-1', type: 'transfer', amountCents: 6_000, description: null }),
          ]
        : [],
    )
    renderAccounts()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver movimentos de Reserva' }))
    const detail = within(screen.getByRole('dialog', { name: 'Reserva' }))
    const movements = within(await detail.findByRole('list', { name: 'Movimentações: Reserva' }))
    const [withdrawal, depositRow] = movements.getAllByRole('listitem')
    // A withdrawal is highlighted: clay row, "Resgate" badge and its reason
    expect(withdrawal).toHaveClass('tx-row--alert')
    expect(within(withdrawal!).getAllByText('Resgate')).toHaveLength(2)
    expect(within(withdrawal!).getByText('· Conserto')).toBeInTheDocument()
    expect(within(depositRow!).getByText('Depósito')).toBeInTheDocument()

    fireEvent.click(detail.getByRole('button', { name: 'Depositar' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Depositar em Reserva' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Depositar' }))
    expect(sheet.getByText('Informe o valor.')).toBeInTheDocument()
    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '10000' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Depositar' }))
    await waitFor(() => expect(txApi.deposit).toHaveBeenCalledWith(checking, box, { amountCents: 10_000 }))
  })

  it('records a yield', async () => {
    renderAccounts()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver movimentos de Reserva' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Rendimento' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Rendimento de Reserva' }))
    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '123' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Registrar rendimento' }))
    await waitFor(() => expect(txApi.recordYield).toHaveBeenCalledWith(box, { amountCents: 123 }))
  })

  it('a withdrawal requires a reason and cannot exceed the balance', async () => {
    renderAccounts()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver movimentos de Reserva' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Resgatar' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Resgatar de Reserva' }))
    expect(sheet.getByText(/fica destacado no extrato/)).toHaveClass('movement-note--alert')

    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '30000' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Resgatar' }))
    expect(sheet.getByText('O resgate não pode passar do saldo da caixinha (R$ 250,00).')).toBeInTheDocument()
    expect(sheet.getByText('Informe o motivo do resgate.')).toBeInTheDocument()
    expect(txApi.withdraw).not.toHaveBeenCalled()

    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '5000' } })
    fireEvent.change(sheet.getByLabelText('Motivo'), { target: { value: 'Conserto do carro' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Resgatar' }))
    await waitFor(() =>
      expect(txApi.withdraw).toHaveBeenCalledWith(box, checking, { amountCents: 5_000, reason: 'Conserto do carro' }),
    )
  })

  it('"Resgatar" on a box card transfers back to checking', async () => {
    renderAccounts()
    fireEvent.click(await screen.findByRole('button', { name: 'Resgatar de Reserva' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Resgatar de Reserva' }))
    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '25000' } })
    fireEvent.change(sheet.getByLabelText('Motivo'), { target: { value: 'Conserto' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Resgatar' }))
    await waitFor(() => expect(txApi.withdraw).toHaveBeenCalledWith(box, checking, { amountCents: 25_000, reason: 'Conserto' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('asks for the checking account before a deposit when there is none', async () => {
    setData([box])
    renderAccounts()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver movimentos de Reserva' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Depositar' }))
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Cadastre a conta corrente antes')
  })

  it('keeps the sheet open with an error when saving fails', async () => {
    txApi.reconcile.mockRejectedValue(new Error('boom'))
    renderAccounts()
    fireEvent.click(await screen.findByRole('button', { name: 'Conferir saldo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Conferir' }))
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('Não foi possível salvar')
  })

  it('shows a load error with retry', async () => {
    accountsApi.listAccounts.mockRejectedValueOnce(new Error('boom'))
    renderAccounts()
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('region', { name: 'Conta corrente' })).toBeInTheDocument()
  })

  it('tells when the user has no household', async () => {
    getCurrentHousehold.mockResolvedValue(null)
    renderAccounts()
    expect(await screen.findByText('Sua conta ainda não faz parte de um domicílio.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Contas' })).toBeInTheDocument()
  })

  describe('statement transactions (T11a)', () => {
    const bread = transaction({ id: 'tx-daily', type: 'expense', amountCents: -2_500, description: 'Padaria', categoryId: 'cat-1', monthEntryId: null })
    const light = transaction({ id: 'tx-plan', type: 'expense', amountCents: -10_000, description: 'Luz', monthEntryId: 'entry-1' })
    const moveOut = transaction({ id: 'tx-transfer', type: 'transfer', amountCents: -6_000, description: null, monthEntryId: null })

    async function renderStatement() {
      setData([checking], [{ accountId: 'checking-1', amountCents: -2_500 }], [bread, light, moveOut])
      render(
        <MemoryRouter>
          <Accounts />
        </MemoryRouter>,
      )
      await expand('Conta corrente')
    }

    it('daily expenses and plan transactions open; transfers do not', async () => {
      await renderStatement()
      expect(await screen.findByRole('button', { name: 'Editar Padaria, −R$ 25,00' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Ver Luz, −R$ 100,00' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Transferência enviada/ })).not.toBeInTheDocument()
    })

    it('edits a daily expense from the statement and reloads the balance', async () => {
      await renderStatement()
      fireEvent.click(await screen.findByRole('button', { name: 'Editar Padaria, −R$ 25,00' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Editar gasto' }))
      fireEvent.click(await sheet.findByRole('button', { name: 'Farmácia' }))
      fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '3000' } })
      fireEvent.change(sheet.getByLabelText('Descrição'), { target: { value: 'Remédio' } })

      txApi.listMovements.mockResolvedValue([{ accountId: 'checking-1', amountCents: -3_000 }])
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() =>
        expect(txApi.updateManualTransaction).toHaveBeenCalledWith('tx-daily', {
          amountCents: 3_000,
          categoryId: 'cat-2',
          description: 'Remédio',
          date: '2026-12-05',
        }),
      )
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(await screen.findByLabelText('Saldo: R$ 970,00')).toBeInTheDocument()
    })

    it('deletes a daily expense after confirmation and the balance updates', async () => {
      await renderStatement()
      expect(await screen.findByLabelText('Saldo: R$ 975,00')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Editar Padaria, −R$ 25,00' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Editar gasto' }))
      fireEvent.click(sheet.getByRole('button', { name: 'Excluir' }))

      txApi.listMovements.mockResolvedValue([])
      fireEvent.click(within(sheet.getByRole('group', { name: 'Confirmar exclusão' })).getByRole('button', { name: 'Excluir' }))
      await waitFor(() => expect(txApi.deleteManualTransaction).toHaveBeenCalledWith('tx-daily'))
      expect(await screen.findByLabelText('Saldo: R$ 1.000,00')).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('a plan transaction points to its item in the month instead of editing', async () => {
      await renderStatement()
      fireEvent.click(await screen.findByRole('button', { name: 'Ver Luz, −R$ 100,00' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Luz' }))
      expect(sheet.getByText('Gerado pelo item Luz do Mês.')).toBeInTheDocument()
      expect(sheet.getByRole('link', { name: 'Abrir no Mês' })).toHaveAttribute('href', '/mes/2026-12?aba=saidas')
      expect(sheet.queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument()
    })

    it('keeps the sheet open with an error when deleting fails', async () => {
      txApi.deleteManualTransaction.mockRejectedValue(new Error('boom'))
      await renderStatement()
      fireEvent.click(await screen.findByRole('button', { name: 'Editar Padaria, −R$ 25,00' }))
      fireEvent.click(screen.getByRole('button', { name: 'Excluir' }))
      fireEvent.click(within(screen.getByRole('group', { name: 'Confirmar exclusão' })).getByRole('button', { name: 'Excluir' }))
      expect(await within(screen.getByRole('dialog')).findByText('Não foi possível salvar. Tente novamente.')).toBeInTheDocument()
    })
  })

  describe('cards (T12)', () => {
    // Closes on the 5th, due on the 12th; "today" is 2026-12-09, so December shows the statement due 12/12.
    const card = account({ id: 'card-1', type: 'card', name: 'Cartão A', bank: 'Banco Z', openingBalanceCents: 0, closingDay: 5, dueDay: 12 })

    function renderPage() {
      return render(
        <MemoryRouter>
          <Accounts />
        </MemoryRouter>,
      )
    }

    it("lists each card with the statement due in the month and a link to its statements", async () => {
      setData([checking, card])
      txApi.listTransactions.mockImplementation(async (filter: { accountId: string; from?: string }) =>
        filter.accountId === 'card-1'
          ? [
              transaction({ id: 'p1', accountId: 'card-1', type: 'expense', amountCents: -3_334, invoiceMonth: '2027-01-01', monthEntryId: null }),
              transaction({ id: 'p2', accountId: 'card-1', type: 'expense', amountCents: -9_999, invoiceMonth: '2026-12-01', monthEntryId: null }),
            ]
          : [],
      )
      renderPage()
      const region = within(await screen.findByRole('region', { name: 'Cartão A' }))
      expect(region.getByText('Banco Z')).toBeInTheDocument()
      expect(region.getByLabelText('Fatura do mês · vence 12/12: R$ 99,99')).toBeInTheDocument()
      expect(region.getByText('fecha 05/12')).toBeInTheDocument()
      expect(region.queryByText('Sem registro')).not.toBeInTheDocument()
      expect(region.getByRole('link', { name: 'Ver faturas de Cartão A' })).toHaveAttribute('href', '/contas/cartoes/card-1')
      expect(txApi.listTransactions).toHaveBeenCalledWith({ accountId: 'card-1' })
      // A card is not a savings box nor the checking account.
      expect(screen.queryByText('Nenhuma caixinha ainda.')).toBeInTheDocument()
    })

    it('"Editar" on a card opens the form prefilled, and saves or archives it', async () => {
      setData([checking, card])
      txApi.listTransactions.mockImplementation(async (filter: { accountId: string }) =>
        filter.accountId === 'card-1'
          ? [transaction({ id: 'p1', accountId: 'card-1', type: 'expense', amountCents: -3_334, invoiceMonth: '2027-01-01', monthEntryId: null })]
          : [],
      )
      cardsApi.updateCard.mockResolvedValue({})
      cardsApi.removeCard.mockResolvedValue('archived')
      renderPage()
      const region = within(await screen.findByRole('region', { name: 'Cartão A' }))
      fireEvent.click(region.getByRole('button', { name: 'Editar Cartão A' }))
      let sheet = within(screen.getByRole('dialog', { name: 'Editar cartão' }))
      expect(sheet.getByLabelText('Nome do cartão')).toHaveValue('Cartão A')
      expect(sheet.getByLabelText('Banco')).toHaveValue('Banco Z')
      expect(sheet.getByLabelText('Dia do fechamento')).toHaveValue('5')
      expect(sheet.getByLabelText('Dia do vencimento')).toHaveValue('12')
      expect(sheet.getByRole('button', { name: 'Azul' })).toHaveAttribute('aria-pressed', 'true')
      fireEvent.click(sheet.getByRole('button', { name: 'Verde' }))
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() =>
        expect(cardsApi.updateCard).toHaveBeenCalledWith(card, { name: 'Cartão A', bank: 'Banco Z', closingDay: 5, dueDay: 12, color: 'green' }),
      )
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

      fireEvent.click(within(await screen.findByRole('region', { name: 'Cartão A' })).getByRole('button', { name: 'Editar Cartão A' }))
      sheet = within(screen.getByRole('dialog', { name: 'Editar cartão' }))
      fireEvent.click(sheet.getByRole('button', { name: 'Excluir' }))
      expect(sheet.getByText(/O cartão tem lançamentos, então é arquivado/)).toBeInTheDocument()
      fireEvent.click(within(sheet.getByRole('group', { name: 'Confirmar exclusão' })).getByRole('button', { name: 'Excluir' }))
      await waitFor(() => expect(cardsApi.removeCard).toHaveBeenCalledWith(card))
    })

    it('creates a card with closing and due days', async () => {
      setData([checking])
      renderPage()
      const section = within(await screen.findByRole('region', { name: 'Cartões' }))
      expect(section.getByText('Nenhum cartão ainda.')).toBeInTheDocument()
      fireEvent.click(section.getByRole('button', { name: 'Cadastrar cartão' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Novo cartão' }))
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      expect(sheet.getByText('Informe o nome.')).toBeInTheDocument()
      expect(sheet.getByText('Informe o dia do fechamento (de 1 a 31).')).toBeInTheDocument()
      expect(sheet.getByText('Informe o dia do vencimento (de 1 a 31).')).toBeInTheDocument()
      fireEvent.change(sheet.getByLabelText('Nome do cartão'), { target: { value: 'Cartão A' } })
      fireEvent.change(sheet.getByLabelText('Banco'), { target: { value: 'Banco Z' } })
      fireEvent.change(sheet.getByLabelText('Dia do fechamento'), { target: { value: '5' } })
      fireEvent.change(sheet.getByLabelText('Dia do vencimento'), { target: { value: '12' } })
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() =>
        expect(cardsApi.createCard).toHaveBeenCalledWith(household.id, { name: 'Cartão A', bank: 'Banco Z', closingDay: 5, dueDay: 12 }),
      )
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    })
  })

  describe('collapsible statements (P-1)', () => {
    const bread = transaction({ id: 'tx-daily', type: 'expense', amountCents: -2_500, description: 'Padaria', categoryId: 'cat-1', monthEntryId: null })

    it('starts collapsed with the count, expands, and remembers it for the session', async () => {
      setData([checking], [], [bread])
      const first = renderAccounts()
      const toggle = await screen.findByRole('button', { name: 'Ver extrato (1) · Conta corrente' })
      expect(toggle).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByText('Padaria')).not.toBeInTheDocument()
      fireEvent.click(toggle)
      expect(toggle).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByText('Padaria')).toBeInTheDocument()

      first.unmount()
      renderAccounts()
      const again = await screen.findByRole('button', { name: 'Ver extrato (1) · Conta corrente' })
      expect(again).toHaveAttribute('aria-expanded', 'true')
      fireEvent.click(again)
      expect(screen.queryByText('Padaria')).not.toBeInTheDocument()
    })

    it("follows the selected month", async () => {
      setData([checking])
      renderAccounts()
      await screen.findByRole('button', { name: 'Ver extrato (0) · Conta corrente' })
      fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
      const previous = addMonths(currentMonth(), -1)
      await waitFor(() =>
        expect(txApi.listTransactions).toHaveBeenCalledWith({ accountId: 'checking-1', from: previous, before: currentMonth() }),
      )
    })

    it("lists the purchases of a card's selected statement, without its payments", async () => {
      const card = account({ id: 'card-1', type: 'card', name: 'Cartão A', openingBalanceCents: 0, closingDay: 5, dueDay: 12 })
      setData([card])
      const onCard = { accountId: 'card-1', monthEntryId: null, invoiceMonth: '2026-12-01' }
      txApi.listTransactions.mockResolvedValue([
        transaction({ ...onCard, id: 'p1', type: 'expense', amountCents: -3_334, description: 'Livro' }),
        transaction({ ...onCard, id: 'pay', type: 'transfer', amountCents: 3_334, description: null }),
        transaction({ ...onCard, id: 'old', type: 'expense', amountCents: -100, description: 'Café', invoiceMonth: '2027-01-01' }),
      ])
      render(
        <MemoryRouter>
          <Accounts />
        </MemoryRouter>,
      )
      await expand('Cartão A')
      const list = within(screen.getByRole('list', { name: 'Cartão A · Compras da fatura de dez/2026' }))
      expect(list.getAllByRole('listitem')).toHaveLength(1)
      expect(list.getByText('Livro')).toBeInTheDocument()
    })
  })

  it('"Editar" changes an account\'s name, bank and color', async () => {
    renderAccounts()
    const region = await screen.findByRole('region', { name: 'Conta corrente' })
    expect(region).toHaveAttribute('data-accent', 'red')
    fireEvent.click(within(region).getByRole('button', { name: 'Editar Conta corrente' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Editar conta corrente' }))
    expect(sheet.getByRole('button', { name: 'Vermelho' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(sheet.getByRole('button', { name: 'Roxo' }))
    expect(sheet.getByText('Cor escolhida: Roxo')).toBeInTheDocument()
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(accountsApi.updateAccount).toHaveBeenCalledWith('checking-1', { name: 'Conta corrente', bank: 'Banco X', color: 'purple' }),
    )
  })
})

describe('links from hints and first steps (?abrir=, ADR-051)', () => {
  it.each([
    ['saldo', 'Conferir saldo'],
    ['cartao', 'Novo cartão'],
    ['caixinha', 'Nova caixinha'],
  ])('"?abrir=%s" opens that sheet, and closing it does not bring it back', async (request, title) => {
    renderAccounts(`/contas?abrir=${request}`)
    expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('without a conta corrente, "?abrir=saldo" asks to create it', async () => {
    setData([box])
    renderAccounts('/contas?abrir=saldo')
    expect(await screen.findByRole('dialog', { name: 'Nova conta corrente' })).toBeInTheDocument()
  })
})

describe('salary-only profile (ADR-051)', () => {
  const business = account({ id: 'biz-1', type: 'business', name: 'Conta PJ' })

  it('hides the Conta PJ', async () => {
    setData([checking, business])
    getIncomeProfile.mockResolvedValue('clt')
    renderAccounts()
    await screen.findByRole('region', { name: 'Conta corrente' })
    expect(screen.queryByRole('region', { name: 'Conta PJ' })).not.toBeInTheDocument()
  })

  it.each(['cnpj', 'both', null])('shows it with the profile %s', async (profile) => {
    setData([checking, business])
    getIncomeProfile.mockResolvedValue(profile)
    renderAccounts()
    expect(await screen.findByRole('region', { name: 'Conta PJ' })).toBeInTheDocument()
  })
})

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../data/accounts.ts'
import type { Transaction } from '../data/transactions.ts'
import { addMonths, currentMonth, monthLabel } from '../domain/month.ts'
import { HideValuesProvider, HideValuesToggle } from '../ui/HideValues.tsx'

const accountsApi = vi.hoisted(() => ({
  listAccounts: vi.fn(),
  createAccount: vi.fn(),
  updateAccount: vi.fn(),
  markEmergencyFund: vi.fn(),
  updateGoal: vi.fn(),
}))
const emergencyApi = vi.hoisted(() => ({
  syncEmergencyFund: vi.fn(),
  markSuggestionSeen: vi.fn(),
  saveCoverage: vi.fn(),
  withFollowedGoal: async <T,>(accounts: T) => accounts,
}))
vi.mock('../data/emergencyFund.ts', () => emergencyApi)
const yieldsApi = vi.hoisted(() => ({ listLastYieldDates: vi.fn() }))
vi.mock('../data/yields.ts', () => yieldsApi)
const txApi = vi.hoisted(() => ({
  listMovements: vi.fn(),
  listTransactions: vi.fn(),
  deposit: vi.fn(),
  updateSavingsBalance: vi.fn(),
  withdraw: vi.fn(),
  reconcile: vi.fn(),
  updateManualTransaction: vi.fn(),
  deleteManualTransaction: vi.fn(),
  localDate: () => '2026-12-09',
}))
const cardsApi = vi.hoisted(() => ({
  CardStillOwedError: class extends Error {
    constructor(readonly pending: { month: string; remainingCents: number }[]) {
      super('owed')
    }
  },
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
  yieldsApi.listLastYieldDates.mockResolvedValue(new Map())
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
    txApi.updateSavingsBalance,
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

  const record = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar valor em Reserva' }))
    return within(screen.getByRole('dialog', { name: 'Registrar valor em Reserva' }))
  }

  it('the box card offers "Registrar valor" and "Resgatar", and its statement shows yields and losses', async () => {
    txApi.listTransactions.mockImplementation(async (filter: { accountId: string; from?: string }) =>
      filter.accountId === 'box-1'
        ? [
            transaction({ id: 'w', accountId: 'box-1', type: 'withdrawal', amountCents: -1_000, description: 'Conserto' }),
            transaction({ id: 'y', accountId: 'box-1', type: 'yield', amountCents: 300, description: null }),
            transaction({ id: 'l', accountId: 'box-1', type: 'yield', amountCents: -200, description: null }),
            transaction({ id: 'd', accountId: 'box-1', type: 'transfer', amountCents: 6_000, description: null }),
          ]
        : [],
    )
    renderAccounts()
    expect(await screen.findByRole('button', { name: 'Registrar valor em Reserva' })).toHaveTextContent('Registrar valor')
    expect(screen.getByRole('button', { name: 'Resgatar de Reserva' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ver movimentos/ })).not.toBeInTheDocument()
    await expand('Reserva')
    const list = within(screen.getByRole('list', { name: `Reserva · Extrato de ${monthLabel(currentMonth())}` }))
    const [withdrawal, yielded, loss, depositRow] = list.getAllByRole('listitem')
    expect(withdrawal).toHaveClass('tx-row--alert')
    expect(within(yielded!).getByText('Rendimento')).toBeInTheDocument()
    expect(within(loss!).getByText('Ajuste negativo (perda ou taxa)')).toBeInTheDocument()
    expect(within(depositRow!).getByText('Depósito')).toBeInTheDocument()
  })

  it('shows "Saldo conferido em" only for a box already checked', async () => {
    yieldsApi.listLastYieldDates.mockResolvedValue(new Map([['box-1', '2026-12-08']]))
    setData([checking, box, account({ id: 'box-2', type: 'savings', name: 'Viagem' })])
    renderAccounts()
    expect(within(await screen.findByRole('region', { name: 'Reserva' })).getByText('Saldo conferido em 08/12')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Viagem' })).queryByText(/Saldo conferido/)).not.toBeInTheDocument()
  })

  it('deposits from checking on the date chosen', async () => {
    renderAccounts()
    const sheet = await record()
    expect(sheet.getByRole('tab', { name: 'Depositar' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(sheet.getByRole('button', { name: 'Depositar' }))
    expect(sheet.getByText('Informe o valor.')).toBeInTheDocument()
    expect(sheet.getByLabelText('Data')).toHaveValue('2026-12-09')
    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '10000' } })
    fireEvent.change(sheet.getByLabelText('Data'), { target: { value: '2026-12-10' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Depositar' }))
    expect(sheet.getByText('A data não pode ser no futuro.')).toBeInTheDocument()
    fireEvent.change(sheet.getByLabelText('Data'), { target: { value: '2026-12-08' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Depositar' }))
    await waitFor(() => expect(txApi.deposit).toHaveBeenCalledWith(checking, box, { amountCents: 10_000, date: '2026-12-08' }))
  })

  describe('"Atualizar saldo" (the box holds R$ 250,00)', () => {
    const balanceField = 'Saldo atual (como aparece no banco ou na corretora)'
    async function open() {
      // The box's history: what the page's balance is made of.
      txApi.listTransactions.mockImplementation(async (filter: { accountId: string; from?: string }) =>
        filter.accountId === 'box-1' && !filter.from
          ? [transaction({ id: 'd', accountId: 'box-1', type: 'transfer', amountCents: 5_000, date: '2026-12-02' })]
          : [],
      )
      renderAccounts()
      const sheet = await record()
      fireEvent.click(sheet.getByRole('tab', { name: 'Atualizar saldo' }))
      await sheet.findByText('Saldo no app: R$ 250,00')
      return sheet
    }
    const type = (sheet: Awaited<ReturnType<typeof open>>, value: string) =>
      fireEvent.change(sheet.getByLabelText(balanceField), { target: { value } })

    it('previews and saves a yield, in cents', async () => {
      const sheet = await open()
      expect(sheet.getByRole('button', { name: 'Salvar' })).toBeDisabled()
      type(sheet, '25001')
      expect(sheet.getByText('Saldo no app: R$ 250,00 · Rendimento: +R$ 0,01')).toBeInTheDocument()
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() =>
        expect(txApi.updateSavingsBalance).toHaveBeenCalledWith(box, { balanceCents: 25_001, date: '2026-12-09', allowLoss: false }),
      )
    })

    it('compares with the balance on the date chosen', async () => {
      const sheet = await open()
      fireEvent.change(sheet.getByLabelText('Data'), { target: { value: '2026-12-01' } })
      type(sheet, '20500')
      expect(sheet.getByText('Saldo no app: R$ 200,00 · Rendimento: +R$ 5,00')).toBeInTheDocument()
    })

    it('saves nothing when they match', async () => {
      const sheet = await open()
      type(sheet, '25000')
      expect(sheet.getByText('Saldo no app: R$ 250,00 · Nada a registrar')).toBeInTheDocument()
      expect(sheet.getByRole('button', { name: 'Salvar' })).toBeDisabled()
      fireEvent.submit(sheet.getByRole('form', { name: 'Atualizar saldo' }))
      expect(txApi.updateSavingsBalance).not.toHaveBeenCalled()
    })

    it('warns about a lower balance and saves only after confirming', async () => {
      const sheet = await open()
      type(sheet, '24000')
      expect(sheet.getByText('Saldo no app: R$ 250,00 · Ajuste negativo: −R$ 10,00')).toBeInTheDocument()
      expect(sheet.getByRole('alert')).toHaveTextContent('O saldo informado é menor que o do app')
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      expect(txApi.updateSavingsBalance).not.toHaveBeenCalled()
      fireEvent.click(sheet.getByRole('button', { name: 'Voltar' }))
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      fireEvent.click(sheet.getByRole('button', { name: 'Confirmar ajuste negativo' }))
      await waitFor(() =>
        expect(txApi.updateSavingsBalance).toHaveBeenCalledWith(box, { balanceCents: 24_000, date: '2026-12-09', allowLoss: true }),
      )
    })
  })

  it('a withdrawal requires a reason and cannot exceed the balance', async () => {
    renderAccounts()
    fireEvent.click(await screen.findByRole('button', { name: 'Resgatar de Reserva' }))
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
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar valor em Reserva' }))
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

    it('a card out of use shows only in a month with value, else by name to turn it on again', async () => {
      const off = { ...card, inUse: false }
      setData([checking, off])
      txApi.listTransactions.mockResolvedValue([])
      renderPage()
      const resting = within(await screen.findByRole('region', { name: 'Cartões fora de uso' }))
      expect(screen.queryByRole('region', { name: 'Cartão A' })).not.toBeInTheDocument()
      fireEvent.click(resting.getByRole('button', { name: 'Editar Cartão A' }))
      const toggle = within(screen.getByRole('dialog', { name: 'Editar cartão' })).getByRole('switch', { name: 'Cartão em uso' })
      expect(toggle).not.toBeChecked()
      fireEvent.click(toggle)
      cardsApi.updateCard.mockResolvedValue({})
      fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
      await waitFor(() => expect(cardsApi.updateCard).toHaveBeenCalledWith(off, expect.objectContaining({ inUse: true })))
    })

    it('a card out of use with something on the statement shows normally', async () => {
      setData([checking, { ...card, inUse: false }])
      txApi.listTransactions.mockImplementation(async (filter: { accountId: string }) =>
        filter.accountId === 'card-1'
          ? [transaction({ id: 'p1', accountId: 'card-1', type: 'expense', amountCents: -5_000, invoiceMonth: currentMonth() })]
          : [],
      )
      renderPage()
      expect(await screen.findByRole('region', { name: 'Cartão A' })).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Cartões fora de uso' })).not.toBeInTheDocument()
    })

    it('says why a card with something to pay cannot be turned off', async () => {
      setData([checking, card])
      cardsApi.updateCard.mockRejectedValue(new cardsApi.CardStillOwedError([{ month: '2027-01-01', remainingCents: 3_334 }]))
      renderPage()
      fireEvent.click(within(await screen.findByRole('region', { name: 'Cartão A' })).getByRole('button', { name: 'Editar Cartão A' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Editar cartão' }))
      fireEvent.click(sheet.getByRole('switch', { name: 'Cartão em uso' }))
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      expect(await sheet.findByRole('alert')).toHaveTextContent('fatura de jan/2027, falta R$ 33,34')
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

describe('Fundo de emergência (P-9)', () => {
  const fund = (extra: object) => ({
    pastCost: { cents: 0, months: 0 },
    profile: null,
    coverage: null,
    lastNotified: null,
    months: 6,
    suggestionCents: 3_020_000,
    box: null,
    goalUpdated: false,
    ...extra,
  })
  const reserve = { ...box, isEmergencyFund: true }

  beforeEach(() => {
    emergencyApi.syncEmergencyFund.mockReset()
    emergencyApi.syncEmergencyFund.mockResolvedValue(fund({ cost: { cents: 502_501, months: 4 }, profile: 'clt' }))
    emergencyApi.markSuggestionSeen.mockReset()
    emergencyApi.markSuggestionSeen.mockResolvedValue(undefined)
    emergencyApi.saveCoverage.mockResolvedValue(undefined)
    accountsApi.markEmergencyFund.mockResolvedValue({})
    accountsApi.updateGoal.mockResolvedValue({})
  })

  async function openSheet() {
    fireEvent.click(await screen.findByRole('button', { name: 'Fundo de emergência' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Fundo de emergência' }))
    await sheet.findByRole('radiogroup', { name: 'Meses para cobrir' })
    return sheet
  }

  it('without boxes: explains, suggests, and opens the new box form prefilled and editable', async () => {
    setData([checking])
    renderAccounts()
    const sheet = await openSheet()
    expect(sheet.getByText(/perda de renda.*não no que você ganha/)).toBeInTheDocument()
    expect(sheet.getByText('Seu custo mensal: R$ 5.025,01 (mediana de 4 meses)')).toBeInTheDocument()
    expect(sheet.getByRole('radio', { name: '6 meses' })).toBeChecked()
    expect(sheet.getByText('Recomendado: 6 meses, porque você é CLT.')).toBeInTheDocument()
    expect(sheet.getByText('Sugestão: R$ 30.200,00')).toBeInTheDocument()
    expect(sheet.queryByRole('button', { name: 'Usar uma caixinha que já tenho' })).not.toBeInTheDocument()

    fireEvent.click(sheet.getByRole('button', { name: 'Criar caixinha de reserva' }))
    const form = within(screen.getByRole('dialog', { name: 'Nova caixinha' }))
    expect(form.getByLabelText('Nome')).toHaveValue('Reserva de emergência')
    expect(form.getByLabelText('Meta')).toHaveValue('R$ 30.200,00')
    expect(form.getByRole('checkbox', { name: /reserva de emergência/ })).toBeChecked()
    fireEvent.change(form.getByLabelText('Nome'), { target: { value: 'Imprevistos' } })
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(accountsApi.createAccount).toHaveBeenCalledWith(household.id, {
        type: 'savings',
        name: 'Imprevistos',
        bank: '',
        openingBalanceCents: 0,
        goalCents: 3_020_000,
        isEmergencyFund: true,
        followSuggestion: true,
      }),
    )
  })

  it('saves the months picked and updates the suggestion', async () => {
    emergencyApi.syncEmergencyFund.mockResolvedValue(fund({ cost: { cents: 100_000, months: 0 }, profile: 'both' }))
    renderAccounts()
    const sheet = await openSheet()
    expect(sheet.getByText('Seu custo mensal: R$ 1.000,00 (baseado no plano deste mês)')).toBeInTheDocument()
    expect(sheet.getByText('Recomendado: 12 meses, porque sua renda vem do CNPJ.')).toBeInTheDocument()
    fireEvent.click(sheet.getByRole('radio', { name: '3 meses' }))
    expect(sheet.getByText('Sugestão: R$ 3.000,00')).toBeInTheDocument()
    await waitFor(() => expect(emergencyApi.saveCoverage).toHaveBeenCalledWith(household.id, 3))
  })

  it('goes back to the saved months when saving fails', async () => {
    emergencyApi.saveCoverage.mockRejectedValue(new Error('boom'))
    renderAccounts()
    const sheet = await openSheet()
    fireEvent.click(sheet.getByRole('radio', { name: '12 meses' }))
    expect(await sheet.findByRole('alert')).toHaveTextContent('Não foi possível salvar os meses')
    expect(sheet.getByRole('radio', { name: '6 meses' })).toBeChecked()
  })

  it('marks a box the household already has', async () => {
    const trip = account({ id: 'box-2', type: 'savings', name: 'Viagem' })
    setData([checking, box, trip])
    renderAccounts()
    const sheet = await openSheet()
    fireEvent.click(sheet.getByRole('button', { name: 'Usar uma caixinha que já tenho' }))
    fireEvent.change(sheet.getByLabelText('Qual caixinha é a sua reserva?'), { target: { value: 'box-2' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Usar esta caixinha' }))
    await waitFor(() => expect(accountsApi.markEmergencyFund).toHaveBeenCalledWith(trip))
  })

  it('with a marked box: shows what is saved and adjusts its goal, offering no second one', async () => {
    setData([checking, reserve], [{ accountId: 'box-1', amountCents: 735_000 }])
    renderAccounts()
    expect(within(await screen.findByRole('region', { name: 'Reserva' })).getByText('Reserva de emergência')).toBeInTheDocument()
    const sheet = await openSheet()
    expect(sheet.getByText('Você tem R$ 7.550,00 guardados (25% da sugestão)')).toBeInTheDocument()
    expect(sheet.queryByRole('button', { name: 'Criar caixinha de reserva' })).not.toBeInTheDocument()
    expect(sheet.queryByRole('button', { name: 'Usar uma caixinha que já tenho' })).not.toBeInTheDocument()
    fireEvent.click(sheet.getByRole('button', { name: 'Ajustar meta da reserva' }))
    const goal = within(screen.getByRole('dialog', { name: 'Ajustar meta da reserva' }))
    expect(goal.getByLabelText('Meta')).toHaveValue('R$ 30.200,00')
    fireEvent.click(goal.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(accountsApi.updateGoal).toHaveBeenCalledWith(reserve, 3_020_000))
  })

  it('says so when there is nothing to base a suggestion on, and retries a failed load', async () => {
    emergencyApi.syncEmergencyFund
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(fund({ cost: { cents: 0, months: 0 }, suggestionCents: 0 }))
    renderAccounts()
    fireEvent.click(await screen.findByRole('button', { name: 'Fundo de emergência' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText(/Ainda não dá para sugerir um valor/)).toBeInTheDocument()
    expect(screen.queryByText(/^Sugestão:/)).not.toBeInTheDocument()
  })

  it('hides every amount with "ocultar valores"', async () => {
    setData([checking, reserve])
    render(
      <MemoryRouter>
        <HideValuesProvider>
          <HideValuesToggle />
          <Accounts />
        </HideValuesProvider>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar valores' }))
    const sheet = await openSheet()
    expect(sheet.getByText('Seu custo mensal: R$ ••••• (mediana de 4 meses)')).toBeInTheDocument()
    expect(sheet.getByText('Sugestão: R$ •••••')).toBeInTheDocument()
    expect(sheet.getByText(/Você tem R\$ ••••• guardados/)).toBeInTheDocument()
    localStorage.clear()
  })

  it('shows how the suggestion moved and why, and counts it as seen', async () => {
    emergencyApi.syncEmergencyFund.mockResolvedValue(
      fund({ cost: { cents: 600_000, months: 6 }, pastCost: { cents: 500_000, months: 3 }, profile: 'clt', suggestionCents: 3_600_000 }),
    )
    renderAccounts('/contas?abrir=fundo')
    const sheet = within(await screen.findByRole('dialog', { name: 'Fundo de emergência' }))
    expect(await sheet.findByText('há 3 meses: R$ 30.000,00 · agora: R$ 36.000,00 (+20%)')).toBeInTheDocument()
    expect(sheet.getByText('Seu custo mensal subiu 20%.')).toBeInTheDocument()
    await waitFor(() => expect(emergencyApi.markSuggestionSeen).toHaveBeenCalledWith(household.id, 3_600_000, 6))
  })

  it('a goal typed by hand stops following the suggestion', async () => {
    const following = { ...reserve, followSuggestion: true }
    setData([checking, following])
    renderAccounts()
    const sheet = await openSheet()
    expect(sheet.getByText(/acompanha a sugestão/)).toBeInTheDocument()
    fireEvent.click(sheet.getByRole('button', { name: 'Ajustar meta da reserva' }))
    const goal = within(screen.getByRole('dialog', { name: 'Ajustar meta da reserva' }))
    fireEvent.change(goal.getByLabelText('Meta'), { target: { value: '100000' } })
    fireEvent.click(goal.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(accountsApi.updateGoal).toHaveBeenCalledWith(following, 100_000, false))
  })

  it('the box edit sheet has both switches; a box that is not the reserve only "não rende"', async () => {
    setData([checking, { ...reserve, followSuggestion: true }])
    renderAccounts()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Reserva' }))
    const form = within(screen.getByRole('dialog', { name: 'Editar caixinha' }))
    expect(form.getByRole('checkbox', { name: 'Meta acompanha a sugestão' })).toBeChecked()
    fireEvent.click(form.getByRole('checkbox', { name: 'Meta acompanha a sugestão' }))
    fireEvent.click(form.getByRole('checkbox', { name: 'Esta caixinha não rende' }))
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(accountsApi.updateAccount).toHaveBeenCalledWith('box-1', expect.objectContaining({ followSuggestion: false, noYield: true })),
    )
  })

  it('the reminder opens the box on "Atualizar saldo"', async () => {
    renderAccounts('/contas?abrir=saldo-caixinha:box-1')
    const sheet = within(await screen.findByRole('dialog', { name: 'Registrar valor em Reserva' }))
    expect(sheet.getByRole('tab', { name: 'Atualizar saldo' })).toHaveAttribute('aria-selected', 'true')
  })
})


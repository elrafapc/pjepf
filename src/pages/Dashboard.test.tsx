import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../data/accounts.ts'
import type { DashboardData } from '../data/dashboard.ts'
import type { Transaction } from '../data/transactions.ts'
import type { BudgetGroup } from '../domain/budget.ts'
import type { MonthItem } from '../domain/recurrence.ts'
import type { SetupFacts } from '../domain/setup.ts'
import { HideValuesProvider, HideValuesToggle } from '../ui/HideValues.tsx'

const api = vi.hoisted(() => ({ getSetupFacts: vi.fn(), getDashboard: vi.fn(), createDistribution: vi.fn(), getCurrentHousehold: vi.fn(), isAdmin: vi.fn() }))
vi.mock('../data/setup.ts', () => ({ getSetupFacts: api.getSetupFacts }))
vi.mock('../data/dashboard.ts', () => ({ getDashboard: api.getDashboard }))
vi.mock('../data/household.ts', () => ({ getCurrentHousehold: api.getCurrentHousehold }))
vi.mock('../data/admin.ts', () => ({ isAdmin: api.isAdmin }))
vi.mock('../data/profitDistribution.ts', async (original) => ({
  ...(await original<typeof import('../data/profitDistribution.ts')>()),
  createDistribution: api.createDistribution,
}))

const { default: Dashboard } = await import('./Dashboard.tsx')
const { OnboardingContext } = await import('../components/useOnboarding.ts')
const { DismissalsContext } = await import('../components/dismissals.ts')

// Fake values only.
const MONTH = '2026-12-01'

function item(overrides: Partial<MonthItem>): MonthItem {
  return {
    month: MONTH,
    recurringItemId: overrides.name ?? 'item',
    entryId: null,
    kind: 'fixed',
    name: 'Item',
    amountCents: 0,
    amountSource: 'default',
    status: 'pending',
    transactionId: null,
    isOwnerSalary: false,
    categoryId: null,
    amountType: 'fixed',
    percent: null,
    base: null,
    budgetGroupId: null,
    debtId: null,
    ...overrides,
  }
}

function account(id: string, type: Account['type'], name: string, overrides: Partial<Account> = {}): Account {
  return {
    id,
    householdId: 'home',
    type,
    name,
    bank: null,
    openingBalanceCents: 0,
    openingDate: '2026-01-01',
    goalCents: null,
    closingDay: null,
    dueDay: null,
    archived: false,
    ...overrides,
  }
}

function transaction(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx',
    householdId: 'home',
    accountId: 'checking',
    date: '2026-12-03',
    competenceMonth: MONTH,
    amountCents: 0,
    type: 'expense',
    categoryId: null,
    description: null,
    transferGroup: null,
    monthEntryId: null,
    invoiceMonth: null,
    installmentNumber: null,
    installmentCount: null,
    purchaseGroup: null,
    debtId: null,
    createdAt: '2026-12-03T00:00:00Z',
    ...overrides,
  }
}

const group = (id: string, name: string, kind: BudgetGroup['kind'], value: number, sort: number): BudgetGroup => ({
  id,
  name,
  kind,
  defaultValue: { type: kind === 'daily' ? 'amount' : 'percent', value },
  sort,
  archived: false,
})

// Revenue 10,000 (pending), costs 3,000 (owner's salary 1,000) → personal income 8,000.
const ITEMS = [
  item({ kind: 'business_revenue', name: 'Cliente Exemplo', amountCents: 1_000_000 }),
  item({ kind: 'business_cost', name: 'Contador', amountCents: 200_000 }),
  item({ kind: 'business_cost', name: 'Pró-labore', amountCents: 100_000, isOwnerSalary: true, status: 'done' }),
  item({ name: 'Aluguel', amountCents: 250_000, dueDay: 5 }),
  item({ name: 'Internet', amountCents: 10_000, dueDay: 20 }),
  item({ name: 'Academia', amountCents: 20_000 }),
]

function data(overrides: Partial<DashboardData> = {}): DashboardData {
  const accounts = [
    account('business', 'business', 'Conta PJ'),
    account('checking', 'checking', 'Conta corrente'),
    account('box', 'savings', 'Reserva', { goalCents: 1_000_000 }),
    account('card', 'card', 'Cartão Exemplo', { closingDay: 1, dueDay: 8 }),
  ]
  return {
    items: ITEMS,
    business: { account: accounts[0]!, balanceCents: 450_000, distributions: [], distributedCents: 100_000, toOwnerCents: 100_000, checkingBalanceCents: null },
    budgetMonth: {
      groups: [
        group('g-fixos', 'Fixos', 'items', 2000, 1),
        group('g-cartoes', 'Cartões', 'cards', 2500, 2),
        group('g-dia', 'Dia a dia', 'daily', 150_000, 3),
        group('g-poupanca', 'Poupança', 'savings', 1500, 4),
      ],
      monthValues: [],
      checkingBalanceCents: 300_000,
      dailySpentCents: 60_000,
      savingsTransferredCents: 0,
      cards: { totalCents: 210_000, paidCents: 0, remainingCents: 210_000 },
    },
    accounts,
    balances: new Map([
      ['business', 450_000],
      ['checking', 300_000],
      ['box', 250_000],
    ]),
    monthTransactions: [
      transaction({ id: 'adj', type: 'adjustment', amountCents: -9_000 }),
      transaction({ id: 'food', categoryId: 'food', amountCents: -60_000 }),
      transaction({ id: 'save-out', type: 'transfer', transferGroup: 't', amountCents: -31_000 }),
      transaction({ id: 'save-in', type: 'transfer', transferGroup: 't', accountId: 'box', amountCents: 31_000 }),
    ],
    statementTransactions: [
      transaction({ id: 'buy', accountId: 'card', categoryId: 'fun', amountCents: -40_000, invoiceMonth: MONTH }),
      transaction({ id: 'old', accountId: 'card', type: 'preloaded_statement', amountCents: -170_000, invoiceMonth: MONTH }),
    ],
    cardTransactions: [
      transaction({ id: 'dec', accountId: 'card', amountCents: -210_000, invoiceMonth: MONTH }),
      transaction({ id: 'jan', accountId: 'card', amountCents: -50_000, invoiceMonth: '2027-01-01' }),
    ],
    checkingSinceMonth: [],
    categories: [
      { id: 'food', householdId: 'home', name: 'Supermercado', icon: null, archived: false },
      { id: 'fun', householdId: 'home', name: 'Lazer', icon: null, archived: true },
    ],
    closed: false,
    startMonth: '2026-10-01',
    ...overrides,
  }
}

function renderDashboard() {
  return render(
    <MemoryRouter initialEntries={['/?mes=2026-12']}>
      <HideValuesProvider>
        <HideValuesToggle />
        <Dashboard />
      </HideValuesProvider>
    </MemoryRouter>,
  )
}

const card = (title: string) => screen.getByRole('region', { name: title })
/** The page's text with non-breaking spaces normalized. */
const textOf = (element: Element) => element.textContent!.replace(/\u00a0/g, ' ')
const loaded = () => screen.findByRole('region', { name: 'A pagar' })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 10, 12) })
  localStorage.clear()
  api.getDashboard.mockReset()
  api.getDashboard.mockResolvedValue(data())
  api.createDistribution.mockReset()
  api.createDistribution.mockResolvedValue({})
  api.getCurrentHousehold.mockReset()
  api.getCurrentHousehold.mockResolvedValue({ id: 'h1', name: 'Casa' })
  api.isAdmin.mockReset()
  api.isAdmin.mockResolvedValue(false)
})

afterEach(() => {
  vi.useRealTimers()
})

/** Everything done, so a test turns off only what it looks at. */
const DONE: SetupFacts = {
  checkingBalanceSet: true,
  cardIds: ['card'],
  cardsHaveEntries: true,
  hasFixedExpense: true,
  hasSavingsBox: true,
  hasDailyExpense: true,
}

function renderWithSetup({ skipped = false, dismissed = [] as string[] } = {}) {
  const add = vi.fn()
  render(
    <MemoryRouter initialEntries={['/?mes=2026-12']}>
      <OnboardingContext.Provider value={{ householdId: 'h1', done: true, skipped, founder: true, displayName: null }}>
        <DismissalsContext.Provider value={{ has: (id) => dismissed.includes(id), add }}>
          <Dashboard />
        </DismissalsContext.Provider>
      </OnboardingContext.Provider>
    </MemoryRouter>,
  )
  return { add }
}

const steps = () => within(screen.getByRole('region', { name: 'Primeiros passos' }))

describe('Início: "Primeiros passos" (ADR-051)', () => {
  it('shows the progress and links each missing step to its screen or sheet', async () => {
    api.getSetupFacts.mockResolvedValue({ ...DONE, checkingBalanceSet: false, hasFixedExpense: false, hasDailyExpense: false })
    renderWithSetup()
    await screen.findByRole('region', { name: 'Primeiros passos' })
    expect(steps().getByText('2 de 5')).toBeInTheDocument()
    expect(steps().getByRole('link', { name: /saldo atual/ })).toHaveAttribute('href', '/contas?abrir=saldo')
    expect(steps().getByRole('link', { name: /despesas fixas/ })).toHaveAttribute('href', '/mes/2026-12?aba=saidas&abrir=fixa')
    expect(steps().getByRole('link', { name: /primeiro gasto/ })).toHaveAttribute('href', '/?abrir=gasto')
    // Done steps are text, not links; no video while no URL is configured.
    expect(steps().queryByRole('link', { name: /caixinha/ })).not.toBeInTheDocument()
    expect(steps().queryByText(/vídeo/)).not.toBeInTheDocument()
  })

  it('adds "Montar meu plano" only while the onboarding was skipped', async () => {
    api.getSetupFacts.mockResolvedValue(DONE)
    renderWithSetup({ skipped: true })
    await screen.findByRole('region', { name: 'Primeiros passos' })
    expect(steps().getByText('5 de 6')).toBeInTheDocument()
    expect(steps().getByRole('link', { name: 'Montar meu plano' })).toHaveAttribute('href', '/boas-vindas')
  })

  it('shows the video step once a URL is configured, and watching it completes it', async () => {
    vi.stubEnv('VITE_INTRO_VIDEO_URL', 'https://example.com/video')
    api.getSetupFacts.mockResolvedValue(DONE)
    const { add } = renderWithSetup()
    await screen.findByRole('region', { name: 'Primeiros passos' })
    const video = steps().getByRole('link', { name: /vídeo de 2 minutos/ })
    expect(video).toHaveAttribute('href', 'https://example.com/video')
    expect(video).toHaveAttribute('target', '_blank')
    fireEvent.click(video)
    expect(add).toHaveBeenCalledWith('video-watched')
    vi.unstubAllEnvs()
  })

  it('is gone when every step is done', async () => {
    api.getSetupFacts.mockResolvedValue(DONE)
    renderWithSetup()
    await loaded()
    expect(screen.queryByRole('region', { name: 'Primeiros passos' })).not.toBeInTheDocument()
  })

  it('can be dismissed, and stays dismissed', async () => {
    api.getSetupFacts.mockResolvedValue({ ...DONE, hasSavingsBox: false })
    const { add } = renderWithSetup()
    await screen.findByRole('region', { name: 'Primeiros passos' })
    fireEvent.click(steps().getByRole('button', { name: 'Dispensar' }))
    expect(add).toHaveBeenCalledWith('first-steps')
  })

  it('does not show once dismissed', async () => {
    api.getSetupFacts.mockResolvedValue({ ...DONE, hasSavingsBox: false })
    renderWithSetup({ dismissed: ['first-steps'] })
    await loaded()
    await waitFor(() => expect(api.getSetupFacts).toHaveBeenCalled())
    expect(screen.queryByRole('region', { name: 'Primeiros passos' })).not.toBeInTheDocument()
  })
})

describe('Início: hints (ADR-051)', () => {
  it('offers what is missing, one hint per block', async () => {
    api.getSetupFacts.mockResolvedValue({ ...DONE, checkingBalanceSet: false, cardsHaveEntries: false, hasFixedExpense: false })
    renderWithSetup({ dismissed: ['first-steps'] })
    expect(await screen.findByRole('link', { name: 'Informe o saldo' })).toHaveAttribute('href', '/contas?abrir=saldo')
    expect(screen.getByRole('link', { name: 'Lance sua fatura' })).toHaveAttribute('href', '/contas/cartoes/card?abrir=fatura')
    expect(screen.getByRole('link', { name: 'Adicionar despesa fixa' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Cadastre o seu' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Crie uma caixinha' })).not.toBeInTheDocument()
  })
})

describe('Início without a household (ADR-049)', () => {
  it('says so and loads nothing else', async () => {
    api.getCurrentHousehold.mockResolvedValue(null)
    renderDashboard()
    expect(await screen.findByText('Sua conta ainda não faz parte de um domicílio.')).toBeInTheDocument()
    expect(api.getDashboard).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Abrir o Admin' })).not.toBeInTheDocument()
  })

  it('points an admin to the admin screen', async () => {
    api.getCurrentHousehold.mockResolvedValue(null)
    api.isAdmin.mockResolvedValue(true)
    renderDashboard()
    expect(await screen.findByRole('link', { name: 'Abrir o Admin' })).toHaveAttribute('href', '/admin')
  })
})

describe('Início', () => {
  it('has no card purchase quick action: "+ Gasto" is the entry', async () => {
    renderDashboard()
    await loaded()
    expect(screen.queryByRole('button', { name: 'Compra no cartão' })).not.toBeInTheDocument()
  })

  it('the pill\'s info button explains the balance and leads to the month\'s plan', async () => {
    function Where() {
      const { pathname, search } = useLocation()
      return <p data-testid="where">{pathname + search}</p>
    }
    render(
      <MemoryRouter initialEntries={['/?mes=2026-12']}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/mes/:month" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    )
    await loaded()
    fireEvent.click(screen.getByRole('button', { name: 'Por que seu saldo está assim' }))
    const sheet = screen.getByRole('dialog', { name: 'Por que seu saldo está assim' })
    expect(textOf(sheet)).toContain('Renda pessoal − tudo previsto no mês')
    // Fixos: 2,800.00 planned against 20% of 8,000.00; Cartões: 2,100.00 against 25%.
    expect(within(sheet).getAllByRole('listitem').map(textOf)).toEqual([
      '▲ Fixos: planejado 20,0%, previsto 35,0% (+R$ 1.200,00)',
      '▲ Cartões: planejado 25,0%, previsto 26,3% (+R$ 100,00)',
    ])
    fireEvent.click(within(sheet).getByRole('link', { name: 'Ver plano do mês' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/mes/2026-12?aba=plano')
  })

  it('shows the blocks in order', async () => {
    renderDashboard()
    await loaded()
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Conta corrente',
      'Para onde foi o dinheiro',
      'A pagar',
      'A receber',
      'Cartões',
      'Planejamento',
      'Caixinhas',
      'Não identificado no mês',
    ])
    expect(api.getDashboard).toHaveBeenCalledWith(MONTH)
  })

  it('shows the checking card and the economic balance', async () => {
    const { container } = renderDashboard()
    await loaded()
    const checking = textOf(card('Conta corrente'))
    expect(checking).toContain('R$ 3.000,00')
    expect(checking).toContain('Projeção no fim do mês:')
    expect(checking).toContain('R$ 600,00 de R$ 1.500,00')
    expect(checking).toContain('R$ 900,00 restantes · 22 dias até o fim do mês')
    expect(within(card('Conta corrente')).getByRole('link', { name: 'Conferir saldo' })).toHaveAttribute('href', '/contas')
    expect(textOf(container.querySelector('.economic-pill')!)).toMatch(/Saldo econômico[▲▼] R\$ /)
  })

  it('shows this week\'s pace and lists every week of the month', async () => {
    api.getDashboard.mockResolvedValue(
      data({
        monthTransactions: [
          transaction({ id: 'week1', categoryId: 'food', amountCents: -60_000 }),
          transaction({ id: 'week2', date: '2026-12-08', categoryId: 'food', amountCents: -40_000 }),
          transaction({ id: 'on-card', date: '2026-12-08', accountId: 'card', categoryId: 'fun', amountCents: -99_000 }),
        ],
      }),
    )
    renderDashboard()
    await loaded()
    const checking = textOf(card('Conta corrente'))
    expect(checking).toContain('Esta semana (07–13/12):R$ 400,00 de R$ 338,71')
    expect(checking).toContain('▲ Acima do ritmo em R$ 61,29')

    fireEvent.click(screen.getByRole('button', { name: 'Ver semanas' }))
    const weeks = within(screen.getByRole('dialog')).getAllByRole('listitem').map(textOf)
    expect(weeks).toHaveLength(5)
    expect(weeks[0]).toBe('01–06/12R$ 600,00 de R$ 290,32▲ Acima do ritmo em R$ 309,68')
    expect(weeks[2]).toBe('14–20/12R$ 0,00 de R$ 338,71✓ Dentro do ritmo')
  })

  it('hides the weekly pace while Dia a dia has no envelope (a new household)', async () => {
    const base = data()
    const zero = base.budgetMonth.groups.map((g) => ({ ...g, defaultValue: { ...g.defaultValue, value: 0 } }))
    api.getDashboard.mockResolvedValue(data({ budgetMonth: { ...base.budgetMonth, groups: zero, dailySpentCents: 0 } }))
    renderDashboard()
    await loaded()
    const checking = card('Conta corrente')
    expect(textOf(checking)).not.toContain('Esta semana')
    expect(within(checking).queryByRole('button', { name: 'Ver semanas' })).not.toBeInTheDocument()
    expect(within(checking).queryByRole('list', { name: 'Semanas do mês' })).not.toBeInTheDocument()
  })

  it('shows only the week list in another month', async () => {
    vi.setSystemTime(new Date(2027, 0, 10, 12))
    renderDashboard()
    await loaded()
    const checking = card('Conta corrente')
    expect(textOf(checking)).not.toContain('Esta semana')
    expect(within(checking).queryByRole('button', { name: 'Ver semanas' })).not.toBeInTheDocument()
    expect(within(within(checking).getByRole('list', { name: 'Semanas do mês' })).getAllByRole('listitem')).toHaveLength(5)
  })

  it('shows spending by category: day to day first, then cards or both', async () => {
    renderDashboard()
    await loaded()
    const flow = card('Para onde foi o dinheiro')
    const rows = () => within(flow).getAllByRole('listitem').map(textOf)
    expect(within(flow).getByRole('tab', { name: 'Dia a dia' })).toHaveAttribute('aria-selected', 'true')
    // The adjustment and the savings transfer are not spending.
    expect(rows()).toEqual(['Supermercado100,0%R$ 600,00'])
    expect(textOf(flow)).toContain('GastosR$ 600,00')

    fireEvent.click(within(flow).getByRole('tab', { name: 'Cartões' }))
    // The pre-loaded statement has no category.
    expect(rows()).toEqual(['Lazer100,0%R$ 400,00'])

    fireEvent.click(within(flow).getByRole('tab', { name: 'Tudo' }))
    expect(rows()).toEqual(['Supermercado60,0%R$ 600,00', 'Lazer40,0%R$ 400,00'])
    expect(textOf(flow)).toContain('GastosR$ 1.000,00')
  })

  it('groups the smaller categories, lists them on click, and always names "Outros"', async () => {
    // Eight categories, "Outros" the smallest: it keeps its name, two others are grouped.
    const names = ['Mercado', 'Farmácia', 'Transporte', 'Casa', 'Lazer', 'Assinaturas', 'Presentes', 'Outros']
    api.getDashboard.mockResolvedValue(
      data({
        categories: names.map((name) => ({ id: name, householdId: 'home', name, icon: null, archived: false })),
        monthTransactions: names.map((name, i) => transaction({ id: name, categoryId: name, amountCents: -(8 - i) * 1_000 })),
      }),
    )
    renderDashboard()
    await loaded()
    const flow = card('Para onde foi o dinheiro')
    const legend = within(flow).getByRole('list', { name: 'Para onde foi o dinheiro' })
    expect(textOf(legend)).toContain('Outros')
    expect(textOf(legend)).not.toContain('Outras')

    const bucket = within(flow).getByRole('button', { name: /Demais categorias \(2\)/ })
    expect(bucket).toHaveAttribute('aria-expanded', 'false')
    expect(within(flow).queryByRole('list', { name: 'Demais categorias (2)' })).not.toBeInTheDocument()
    expect(flow.querySelector('[data-slice="rest"]')).toHaveAttribute('stroke', 'var(--chart-rest)')

    fireEvent.click(bucket)
    expect(bucket).toHaveAttribute('aria-expanded', 'true')
    const grouped = within(flow).getByRole('list', { name: 'Demais categorias (2)' })
    expect(within(grouped).getAllByRole('listitem').map(textOf)).toEqual([
      'Assinaturas8,3%R$ 30,00',
      'Presentes5,6%R$ 20,00',
    ])

    fireEvent.click(bucket)
    expect(bucket).toHaveAttribute('aria-expanded', 'false')
  })

  it('says when nothing was spent in the month', async () => {
    api.getDashboard.mockResolvedValue(data({ monthTransactions: [], statementTransactions: [] }))
    renderDashboard()
    await loaded()
    expect(card('Para onde foi o dinheiro')).toHaveTextContent('Nenhum gasto lançado neste mês')
  })

  it('lists bills by due day with their status, undated last', async () => {
    renderDashboard()
    const pay = await loaded()
    const rows = within(pay).getAllByRole('listitem')
    expect(rows.map((row) => row.querySelector('.dash-row__name')!.textContent)).toEqual([
      'Aluguel',
      'Cartão Exemplo',
      'Internet',
      'Academia',
    ])
    expect(textOf(rows[0]!)).toContain('Atrasado')
    expect(textOf(rows[1]!)).toContain('Atrasado')
    expect(textOf(rows[2]!)).toContain('Vence em 10 dias')
    expect(textOf(rows[3]!)).toContain('Sem data')
    expect(textOf(pay)).toContain('R$ 4.900,00 · 4 itens')
  })

  it('counts only salary and undistributed profit as receivable', async () => {
    renderDashboard()
    await loaded()
    const receive = card('A receber')
    // Salary already received; net profit 7,000 − 1,000 distributed. Revenue of 10,000 is not "for you".
    expect(textOf(receive)).toContain('Para você R$ 6.000,00')
    expect(textOf(receive)).toContain('Receita do CNPJ → Conta PJ')
    // min(balance 4,500, 6,000)
    expect(textOf(receive)).toContain('disponível para distribuirR$ 4.500,00')
  })

  it('registers a distribution and reloads', async () => {
    renderDashboard()
    await loaded()
    fireEvent.click(screen.getByRole('button', { name: 'Distribuir' }))
    const sheet = screen.getByRole('dialog')
    fireEvent.submit(sheet.querySelector('form')!)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.createDistribution).toHaveBeenCalledWith(MONTH, { amountCents: 450_000, date: '2026-12-10' })
    expect(api.getDashboard).toHaveBeenCalledTimes(2)
  })

  it('does not distribute from a closed month', async () => {
    api.getDashboard.mockResolvedValue(data({ closed: true }))
    renderDashboard()
    await loaded()
    expect(screen.queryByRole('button', { name: 'Distribuir' })).not.toBeInTheDocument()
    expect(within(card('A receber')).getByRole('link', { name: 'Ver entradas' })).toBeInTheDocument()
  })

  it('shows each card with its statements and the committed total', async () => {
    renderDashboard()
    await loaded()
    const cards = card('Cartões')
    expect(within(cards).getByRole('link', { name: /Cartão Exemplo/ })).toHaveAttribute('href', '/contas/cartoes/card')
    // Closes on the 1st, due on the 8th: December shows the statement due on 08/12.
    expect(textOf(cards)).toContain('Fatura do mês · vence 08/12R$ 2.100,00')
    // December 2,100 + January 500, both still unpaid.
    expect(textOf(cards)).toContain('Comprometido nos próximos 6 mesesR$ 2.600,00')
  })

  it('shows R$ 0,00 and "Sem registro" when the month\'s statement has nothing on it', async () => {
    api.getDashboard.mockResolvedValue(
      data({ cardTransactions: [transaction({ id: 'jan', accountId: 'card', amountCents: -50_000, invoiceMonth: '2027-01-01' })] }),
    )
    renderDashboard()
    await loaded()
    const cards = card('Cartões')
    expect(textOf(cards)).toContain('Sem registro')
    expect(textOf(cards)).toContain('Fatura do mês · vence 08/12R$ 0,00')
  })

  it('says "Sem dados neste mês" in the pill and the plan before the household\'s first month', async () => {
    api.getDashboard.mockResolvedValue(data({ startMonth: '2027-01-01' }))
    renderDashboard()
    await loaded()
    // December is the current month, so it always has data.
    expect(screen.queryByText('Sem dados neste mês')).not.toBeInTheDocument()

    api.getDashboard.mockResolvedValue(data({ startMonth: '2026-12-01' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    await screen.findByRole('region', { name: 'A pagar' })
    expect(await screen.findAllByText('Sem dados neste mês')).toHaveLength(2)
    expect(textOf(card('Planejamento'))).toContain('Sem dados neste mês')
    expect(screen.queryByText(/▲ R\$|▼ R\$/)).not.toBeInTheDocument()
  })

  it('says in words when a group is short', async () => {
    renderDashboard()
    await loaded()
    // Fixos: planned 2,800 on 20% of 8,000 = 1,600.
    expect(textOf(card('Planejamento'))).toContain('▲ faltam R$ 1.200,00')
    // Dia a dia: 1,500 allocated − 600 spent.
    expect(textOf(card('Planejamento'))).toContain('sobra R$ 900,00')
  })

  it('loads another month from the picker', async () => {
    renderDashboard()
    await loaded()
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    await waitFor(() => expect(api.getDashboard).toHaveBeenLastCalledWith('2026-11-01'))
  })

  it('hides "Não identificado" when it is zero, even with a pre-loaded statement', async () => {
    api.getDashboard.mockResolvedValue(
      data({
        monthTransactions: [],
        statementTransactions: [
          transaction({ accountId: 'card', type: 'preloaded_statement', amountCents: -210_000, invoiceMonth: MONTH }),
        ],
      }),
    )
    renderDashboard()
    await loaded()
    expect(screen.queryByRole('region', { name: 'Não identificado no mês' })).not.toBeInTheDocument()
  })

  it('points to Contas when accounts, cards and boxes are missing', async () => {
    const base = data()
    api.getDashboard.mockResolvedValue(
      data({
        accounts: [],
        balances: new Map(),
        business: { account: null, balanceCents: null, distributions: [], distributedCents: 0, toOwnerCents: 0, checkingBalanceCents: null },
        budgetMonth: { ...base.budgetMonth, checkingBalanceCents: null },
        monthTransactions: [],
        statementTransactions: [],
        cardTransactions: [],
      }),
    )
    renderDashboard()
    await loaded()
    const expected: [string, string][] = [
      ['Conta corrente', 'Nenhuma conta corrente ainda.'],
      ['A receber', 'Nenhuma Conta PJ ainda.'],
      ['Cartões', 'Nenhum cartão ainda.'],
      ['Caixinhas', 'Nenhuma caixinha ainda.'],
    ]
    for (const [title, message] of expected) {
      expect(card(title)).toHaveTextContent(message)
      expect(within(card(title)).getAllByRole('link').some((link) => link.getAttribute('href') === '/contas')).toBe(true)
    }
  })

  it('masks every amount, charts included, when values are hidden', async () => {
    const { container } = renderDashboard()
    await loaded()
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar valores' }))
    expect(textOf(container.querySelector('.donut__center')!)).toContain('R$ •••••')
    expect(textOf(container)).not.toMatch(/R\$ ?\d/)
    for (const labelled of container.querySelectorAll('[aria-label]')) {
      expect(labelled.getAttribute('aria-label')).not.toMatch(/R\$\s?\d/)
    }
  })

  it('offers to try again when loading fails', async () => {
    api.getDashboard.mockRejectedValueOnce(new Error('offline'))
    renderDashboard()
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect(await loaded()).toBeInTheDocument()
  })
})

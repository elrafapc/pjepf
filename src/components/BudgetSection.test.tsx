import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BudgetMonth } from '../data/budget.ts'
import type { BudgetGroup } from '../domain/budget.ts'
import type { MonthItem } from '../domain/recurrence.ts'

const budgetApi = vi.hoisted(() => ({
  getBudgetMonth: vi.fn(),
  saveMonthValues: vi.fn(),
  resetMonthValues: vi.fn(),
}))
vi.mock('../data/budget.ts', () => budgetApi)

const { default: BudgetSection } = await import('./BudgetSection.tsx')

// Fake values only.
const MONTH = '2026-12-01'

function item(overrides: Partial<MonthItem>): MonthItem {
  return {
    month: MONTH,
    recurringItemId: 'item-1',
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

// Revenue 10,000, costs 3,000 (owner's salary 1,000) → personal income 8,000.
const INCOME = [
  item({ kind: 'business_revenue', amountCents: 1_000_000, name: 'Receita' }),
  item({ kind: 'business_cost', amountCents: 200_000, name: 'Contador' }),
  item({ kind: 'business_cost', amountCents: 100_000, isOwnerSalary: true, name: 'Pró-labore', status: 'done' }),
]
const RENT = item({ kind: 'fixed', amountCents: 250_000, name: 'Aluguel', recurringItemId: 'rent' })

const group = (id: string, name: string, kind: BudgetGroup['kind'], type: 'percent' | 'amount', value: number, sort: number): BudgetGroup => ({
  id,
  name,
  kind,
  defaultValue: { type, value },
  sort,
  archived: false,
})

// Base 8,000: Fixos 2,240 · Cartões 2,000 · Dia a dia 1,500 · Poupança 1,200 · Outros 0 → sem destino 1,060.
const GROUPS = [
  group('g-fixos', 'Fixos', 'items', 'percent', 2800, 1),
  group('g-cartoes', 'Cartões', 'cards', 'percent', 2500, 2),
  group('g-dia', 'Dia a dia', 'daily', 'amount', 150_000, 3),
  group('g-poupanca', 'Poupança', 'savings', 'percent', 1500, 4),
  group('g-outros', 'Outros', 'items', 'percent', 0, 5),
]

function budgetMonth(overrides: Partial<BudgetMonth> = {}): BudgetMonth {
  return {
    groups: GROUPS,
    monthValues: [],
    checkingBalanceCents: 300_000,
    dailySpentCents: 60_000,
    savingsTransferredCents: 20_000,
    cards: { totalCents: 210_000, paidCents: 0, remainingCents: 210_000 },
    ...overrides,
  }
}

function renderSection(items: MonthItem[] = [...INCOME, RENT], profitDistributedCents = 0) {
  const props = { month: MONTH, householdId: 'household-1', profitDistributedCents }
  const view = render(
    <MemoryRouter>
      <BudgetSection {...props} items={items} />
    </MemoryRouter>,
  )
  return {
    ...view,
    rerenderWith: (next: MonthItem[]) =>
      view.rerender(
        <MemoryRouter>
          <BudgetSection {...props} items={next} />
        </MemoryRouter>,
      ),
  }
}

function line(label: string): HTMLElement {
  const term = screen.getByText(label, { selector: 'dt' })
  return term.parentElement as HTMLElement
}

/** The month's values as the screen holds them on the defaults, with some replaced. */
function defaultsWith(changes: Record<string, { type: 'percent' | 'amount'; value: number }>) {
  return GROUPS.map((g) => ({ groupId: g.id, value: changes[g.id] ?? g.defaultValue }))
}

beforeEach(() => {
  vi.clearAllMocks()
  budgetApi.getBudgetMonth.mockResolvedValue(budgetMonth())
  budgetApi.saveMonthValues.mockResolvedValue(undefined)
  budgetApi.resetMonthValues.mockResolvedValue(undefined)
})

describe('BudgetSection — projection', () => {
  it('shows the five lines and the projected balance first', async () => {
    renderSection()
    expect(await screen.findByRole('heading', { name: 'Projeção do fim do mês' })).toBeInTheDocument()
    expect(budgetApi.getBudgetMonth).toHaveBeenCalledWith(MONTH)
    expect(line('Saldo atual da conta corrente')).toHaveTextContent('R$ 3.000,00')
    // Profit 7,000 still to receive (the owner's salary was already received).
    expect(line('Entradas a receber')).toHaveTextContent('+ R$ 7.000,00')
    // Rent 2,500 + cards 2,100
    expect(line('Saídas a pagar')).toHaveTextContent('− R$ 4.600,00')
    expect(line('Dia a dia restante')).toHaveTextContent('− R$ 900,00')
    // Dia a dia R$ 1.500 − 600 spent; savings 15% of 8,000 = 1,200, 200 already moved
    expect(line('Poupança a transferir')).toHaveTextContent('− R$ 1.000,00')
    // 3,000 + 7,000 − 4,600 − 900 − 1,000
    const result = screen.getByLabelText('Saldo projetado no fim do mês: R$ 3.500,00')
    expect(result).not.toHaveClass('tone-alert')
    expect(screen.queryByText(/Vai faltar/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ajuda: Projeção do fim do mês' })).toBeInTheDocument()
  })

  it('a negative projection shows "▲ Vai faltar" in clay', async () => {
    budgetApi.getBudgetMonth.mockResolvedValue(budgetMonth({ checkingBalanceCents: -800_000 }))
    renderSection()
    const result = await screen.findByLabelText('Saldo projetado no fim do mês: −R$ 7.500,00')
    expect(result).toHaveClass('tone-alert')
    expect(screen.getByText('▲ Vai faltar R$ 7.500,00')).toHaveClass('tone-alert')
  })

  it('without a checking account points to Contas', async () => {
    budgetApi.getBudgetMonth.mockResolvedValue(budgetMonth({ checkingBalanceCents: null }))
    renderSection()
    expect(await screen.findByText('Cadastre a conta corrente para ver a projeção.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir para Contas' })).toHaveAttribute('href', '/contas')
  })

  it('updates without a reload when an item is marked paid', async () => {
    const view = renderSection()
    expect(await screen.findByLabelText('Saldo projetado no fim do mês: R$ 3.500,00')).toBeInTheDocument()
    expect(line('Saídas a pagar')).toHaveTextContent('− R$ 4.600,00')

    // Paying the rent: the month reloads its items, and the checking balance drops by the same amount.
    budgetApi.getBudgetMonth.mockResolvedValue(budgetMonth({ checkingBalanceCents: 50_000 }))
    view.rerenderWith([...INCOME, { ...RENT, status: 'done' }])

    await waitFor(() => expect(line('Saídas a pagar')).toHaveTextContent('− R$ 2.100,00'))
    expect(line('Saldo atual da conta corrente')).toHaveTextContent('R$ 500,00')
    expect(screen.getByLabelText('Saldo projetado no fim do mês: R$ 3.500,00')).toBeInTheDocument()
    expect(budgetApi.getBudgetMonth).toHaveBeenCalledTimes(2)
  })

  it('does not count the profit once fully distributed', async () => {
    renderSection(undefined, 700_000)
    expect(await screen.findByLabelText('Saldo projetado no fim do mês: −R$ 3.500,00')).toBeInTheDocument()
    expect(line('Entradas a receber')).toHaveTextContent('R$ 0,00')
  })

  it('counts only the profit not yet distributed (ADR-031)', async () => {
    renderSection(undefined, 400_000)
    expect(await screen.findByLabelText('Saldo projetado no fim do mês: −R$ 500,00')).toBeInTheDocument()
    expect(line('Entradas a receber')).toHaveTextContent('+ R$ 3.000,00')
  })
})

describe('BudgetSection — groups', () => {
  it('shows destinado · previsto · pago · sobra per group, with help on the columns', async () => {
    renderSection()
    const fixed = await screen.findByRole('listitem', { name: 'Fixos' })
    expect(fixed).toHaveTextContent('Fixos · 28,0%')
    expect(fixed).not.toHaveTextContent('padrão')
    expect(within(fixed).getByText('Destinado').nextSibling).toHaveTextContent('R$ 2.240,00')
    expect(within(fixed).getByText('Previsto').nextSibling).toHaveTextContent('R$ 2.500,00')
    expect(within(fixed).getByText('Pago').nextSibling).toHaveTextContent('R$ 0,00')
    expect(within(fixed).getByText('Sobra').nextSibling).toHaveTextContent('−R$ 260,00')
    expect(within(fixed).getByText('−R$ 260,00', { selector: '.num' })).toHaveClass('tone-alert')
    expect(within(fixed).getByText('▲ R$ 260,00 acima do destinado')).toHaveClass('tone-alert')

    // An R$ default: its share of the base, and the envelope as planned.
    const daily = screen.getByRole('listitem', { name: 'Dia a dia' })
    expect(daily).toHaveTextContent('Dia a dia · 18,75%')
    expect(within(daily).getByText('Previsto').nextSibling).toHaveTextContent('R$ 1.500,00')
    expect(within(daily).getByText('Pago').nextSibling).toHaveTextContent('R$ 600,00')
    expect(within(daily).queryByText(/acima do destinado/)).not.toBeInTheDocument()

    const savings = screen.getByRole('listitem', { name: 'Poupança' })
    expect(within(savings).getByText('Previsto').nextSibling).toHaveTextContent('R$ 1.200,00')
    expect(within(savings).getByText('Pago').nextSibling).toHaveTextContent('R$ 200,00')
    expect(within(savings).queryByText(/Abaixo da meta/)).not.toBeInTheDocument()

    expect(screen.getByText('Base R$ 8.000,00')).toBeInTheDocument()
    expect(screen.getByText('Este mês usa o planejamento padrão.')).toBeInTheDocument()
    for (const name of ['Destinado', 'Previsto', 'Sobra']) {
      expect(screen.getByRole('button', { name: `Ajuda: ${name}` })).toBeInTheDocument()
    }
    fireEvent.click(screen.getByRole('button', { name: 'Ajuda: Sobra' }))
    expect(screen.getByRole('dialog', { name: 'Sobra' })).toHaveTextContent('Destinado − previsto.')
  })

  it('shows the default in parentheses only when the month differs, and Poupança below it in brass', async () => {
    budgetApi.getBudgetMonth.mockResolvedValue(
      budgetMonth({
        monthValues: [
          { groupId: 'g-fixos', value: { type: 'percent', value: 3200 } },
          { groupId: 'g-dia', value: { type: 'amount', value: 100_000 } },
          { groupId: 'g-poupanca', value: { type: 'percent', value: 1000 } },
        ],
      }),
    )
    renderSection()
    expect(await screen.findByRole('listitem', { name: 'Fixos' })).toHaveTextContent('Fixos · 32,0% (padrão 28,0%)')
    expect(screen.getByRole('listitem', { name: 'Dia a dia' })).toHaveTextContent('Dia a dia · 12,50% (padrão R$ 1.500,00)')
    expect(screen.getByRole('listitem', { name: 'Cartões' })).not.toHaveTextContent('padrão')
    expect(within(screen.getByRole('listitem', { name: 'Poupança' })).getByText('● Abaixo da meta')).toHaveClass('tone-estimated')
    expect(screen.getByText('Este mês usa valores próprios.')).toBeInTheDocument()
  })

  it('lists custom groups with their items and hides archived ones', async () => {
    budgetApi.getBudgetMonth.mockResolvedValue(
      budgetMonth({
        groups: [
          ...GROUPS,
          group('g-escola', 'Escola', 'items', 'amount', 60_000, 6),
          { ...group('g-velho', 'Velho', 'items', 'percent', 1000, 7), archived: true },
        ],
      }),
    )
    renderSection([...INCOME, RENT, item({ kind: 'fixed', amountCents: 50_000, budgetGroupId: 'g-escola', name: 'Mensalidade' })])
    const school = await screen.findByRole('listitem', { name: 'Escola' })
    expect(within(school).getByText('Previsto').nextSibling).toHaveTextContent('R$ 500,00')
    expect(screen.queryByRole('listitem', { name: 'Velho' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Não destinado/)).not.toBeInTheDocument()
  })

  it('"Sem destino" goes to Poupança in one tap and saves the month', async () => {
    renderSection()
    expect(await screen.findByText('Sem destino: R$ 1.060,00')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mandar para a Poupança' }))
    await waitFor(() =>
      expect(budgetApi.saveMonthValues).toHaveBeenCalledWith(
        'household-1',
        MONTH,
        defaultsWith({ 'g-poupanca': { type: 'amount', value: 226_000 } }),
      ),
    )
  })

  it('shows the economic balance: personal income − total planned', async () => {
    renderSection()
    // 8,000 − (2,500 fixed + 2,100 cards + 1,500 daily + 1,200 savings + 0 other) = 700
    expect(await screen.findByLabelText('Saldo econômico: R$ 700,00')).not.toHaveClass('tone-alert')
  })

  it('shows a load error with retry', async () => {
    budgetApi.getBudgetMonth.mockRejectedValueOnce(new Error('boom'))
    renderSection()
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o plano.')
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('heading', { name: 'Planejamento' })).toBeInTheDocument()
  })
})

describe('BudgetSection — "Ajustar este mês"', () => {
  async function openSheet() {
    fireEvent.click(await screen.findByRole('button', { name: 'Ajustar este mês' }))
    return screen.getByRole('dialog', { name: 'Ajustar este mês' })
  }

  it('shows live figures per group and saves only at exactly 100,0%', async () => {
    renderSection()
    const dialog = await openSheet()
    const save = within(dialog).getByRole('button', { name: 'Salvar' })
    const fixed = within(dialog).getByRole('listitem', { name: 'Fixos' })

    expect(within(dialog).getByText('▲ Sobram R$ 1.060,00 sem destino')).toHaveClass('tone-alert')
    expect(save).toBeDisabled()
    expect(within(fixed).getByText('Destinado R$ 2.240,00 · Previsto R$ 2.500,00 · Sobra −R$ 260,00')).toHaveClass('tone-alert')
    // 2,500 of 8,000 = 31,25% → 31,3%; 260 = 3,25 points → 3,3
    expect(within(fixed).getByText('▲ Previsto pede 31,3% · faltam 3,3 pontos')).toHaveClass('tone-alert')
    expect(within(dialog).getByRole('listitem', { name: 'Outros' })).toHaveTextContent('Previsto pede 0,0% · sobram 0,0 pontos')

    // Typing % updates R$, and R$ updates %.
    fireEvent.change(within(dialog).getByLabelText('Fixos em %'), { target: { value: '31,3' } })
    expect(within(dialog).getByLabelText('Fixos em R$')).toHaveValue('R$ 2.504,00')
    expect(within(fixed).getByText('Previsto pede 31,3% · sobram 0,1 pontos')).toHaveClass('tone-neutral')
    fireEvent.change(within(dialog).getByLabelText('Dia a dia em R$'), { target: { value: 'R$ 1.200,000' } })
    expect(within(dialog).getByLabelText('Dia a dia em %')).toHaveValue('150,00')
    fireEvent.change(within(dialog).getByLabelText('Dia a dia em R$'), { target: { value: 'R$ 1.200,00' } })
    expect(within(dialog).getByLabelText('Dia a dia em %')).toHaveValue('15,00')

    // A bad percent shows an error and keeps the last good value.
    fireEvent.change(within(dialog).getByLabelText('Outros em %'), { target: { value: '1,25' } })
    expect(within(dialog).getByText('Use um número de 0 a 100, com até uma casa decimal.')).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText('Outros em %'), { target: { value: '0' } })

    // 2,504 + 2,000 + 1,200 + 1,200 + 0 = 6,904 → sem destino 1,096
    expect(within(dialog).getByText('▲ Sobram R$ 1.096,00 sem destino')).toHaveClass('tone-alert')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Completar com Poupança' }))
    expect(within(dialog).getByText('Total 100,0% · R$ 0,00 sem destino')).not.toHaveClass('tone-alert')
    expect(within(dialog).getByLabelText('Poupança em R$')).toHaveValue('R$ 2.296,00')
    expect(save).toBeEnabled()

    fireEvent.click(save)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(budgetApi.saveMonthValues).toHaveBeenCalledWith(
      'household-1',
      MONTH,
      defaultsWith({
        'g-fixos': { type: 'percent', value: 3130 },
        'g-dia': { type: 'amount', value: 120_000 },
        'g-poupanca': { type: 'amount', value: 229_600 },
        'g-outros': { type: 'percent', value: 0 },
      }),
    )
  })

  it('a new household with no income: no 100% total until there is income, and no "(padrão …)"', async () => {
    const zero = GROUPS.map((g) => ({ ...g, defaultValue: { ...g.defaultValue, value: 0 } }))
    budgetApi.getBudgetMonth.mockResolvedValue(
      budgetMonth({ groups: zero, dailySpentCents: 0, savingsTransferredCents: 0, cards: { totalCents: 0, paidCents: 0, remainingCents: 0 } }),
    )
    renderSection([])
    expect(await screen.findByRole('listitem', { name: 'Fixos' })).not.toHaveTextContent('padrão')
    expect(screen.queryByText('● Abaixo da meta')).not.toBeInTheDocument()
    const dialog = await openSheet()
    expect(within(dialog).getByText(/Sem renda pessoal planejada neste mês/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/Total|Sobram|Faltam/)).not.toBeInTheDocument()
    expect(within(dialog).queryByText(/precisa fechar na renda pessoal/)).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /Completar/ })).not.toBeInTheDocument()
  })

  it('"Cobrir faltas" raises the short groups to what they need and takes it from Poupança', async () => {
    renderSection()
    const dialog = await openSheet()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cobrir faltas (sai da Poupança)' }))
    // Fixos short 260, Cartões short 100 → Poupança 1,200 − 360
    expect(within(dialog).getByLabelText('Fixos em R$')).toHaveValue('R$ 2.500,00')
    expect(within(dialog).getByLabelText('Cartões em R$')).toHaveValue('R$ 2.100,00')
    expect(within(dialog).getByLabelText('Poupança em R$')).toHaveValue('R$ 840,00')
    expect(within(dialog).queryByRole('button', { name: 'Cobrir faltas (sai da Poupança)' })).not.toBeInTheDocument()
    expect(within(dialog).getByText('● Poupança abaixo da meta (padrão 15,0%)')).toHaveClass('tone-estimated')
  })

  it('an R$ group with round % groups closes on the income to the cent with "Completar"', async () => {
    // Base 8,000: Dia a dia R$ 1,681.60 = 21,02%; round percents can't add up to the 78,98% left.
    budgetApi.getBudgetMonth.mockResolvedValue(
      budgetMonth({ monthValues: [{ groupId: 'g-dia', value: { type: 'amount', value: 168_160 } }] }),
    )
    renderSection()
    const dialog = await openSheet()
    const save = within(dialog).getByRole('button', { name: 'Salvar' })
    expect(within(dialog).getByLabelText('Dia a dia em %')).toHaveValue('21,02')
    fireEvent.change(within(dialog).getByLabelText('Fixos em %'), { target: { value: '30' } })
    fireEvent.change(within(dialog).getByLabelText('Cartões em %'), { target: { value: '12' } })
    fireEvent.change(within(dialog).getByLabelText('Poupança em %'), { target: { value: '37' } })
    // 2,400 + 960 + 1,681.60 + 2,960 = 8,001.60: over by R$ 1,60, never shown as a rounded %.
    expect(within(dialog).getByText('▲ Faltam R$ 1,60: o destinado passa da renda pessoal')).toHaveClass('tone-alert')
    expect(save).toBeDisabled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Completar Poupança' }))
    expect(within(dialog).getByLabelText('Poupança em R$')).toHaveValue('R$ 2.958,40')
    expect(within(dialog).getByLabelText('Poupança em %')).toHaveValue('36,98')
    expect(within(dialog).getByText('Total 100,0% · R$ 0,00 sem destino')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Completar Poupança' })).not.toBeInTheDocument()
    expect(save).toBeEnabled()
  })

  it('keeps the sheet open with an error when saving fails', async () => {
    budgetApi.saveMonthValues.mockRejectedValueOnce(new Error('boom'))
    renderSection()
    const dialog = await openSheet()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Completar com Poupança' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Não foi possível salvar.')
  })

  it('a month with its own values can go back to the default', async () => {
    budgetApi.getBudgetMonth.mockResolvedValue(
      budgetMonth({ monthValues: [{ groupId: 'g-fixos', value: { type: 'percent', value: 3000 } }] }),
    )
    renderSection()
    const dialog = await openSheet()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Usar o planejamento padrão' }))
    await waitFor(() => expect(budgetApi.resetMonthValues).toHaveBeenCalledWith(MONTH))
  })

  it('a month on the default has no "Usar o planejamento padrão"', async () => {
    renderSection()
    await openSheet()
    expect(screen.queryByRole('button', { name: 'Usar o planejamento padrão' })).not.toBeInTheDocument()
  })
})

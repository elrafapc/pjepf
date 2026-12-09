import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BudgetMonth } from '../data/budget.ts'
import { DEFAULT_PERCENTAGES } from '../domain/budget.ts'
import type { MonthItem } from '../domain/recurrence.ts'

const budgetApi = vi.hoisted(() => ({
  getBudgetMonth: vi.fn(),
  saveMonthPercentages: vi.fn(),
  resetMonthPercentages: vi.fn(),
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
    budgetGroup: null,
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

function budgetMonth(overrides: Partial<BudgetMonth> = {}): BudgetMonth {
  return {
    percentages: { ...DEFAULT_PERCENTAGES },
    source: 'default',
    envelopeCents: 150_000,
    checkingBalanceCents: 300_000,
    dailySpentCents: 60_000,
    savingsTransferredCents: 20_000,
    cards: { totalCents: 210_000, paidCents: 0, remainingCents: 210_000 },
    ...overrides,
  }
}

function renderSection(items: MonthItem[] = [...INCOME, RENT], profit: { transactionId: string; amountCents: number } | null = null) {
  const props = { month: MONTH, householdId: 'household-1', envelopeCents: 600_000, profit }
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

beforeEach(() => {
  vi.clearAllMocks()
  budgetApi.getBudgetMonth.mockResolvedValue(budgetMonth())
  budgetApi.saveMonthPercentages.mockResolvedValue(undefined)
  budgetApi.resetMonthPercentages.mockResolvedValue(undefined)
})

describe('BudgetSection — projection', () => {
  it('shows the five lines and the projected balance first', async () => {
    renderSection()
    expect(await screen.findByRole('heading', { name: 'Projeção do fim do mês' })).toBeInTheDocument()
    expect(budgetApi.getBudgetMonth).toHaveBeenCalledWith(MONTH, 600_000)
    expect(line('Saldo atual da conta corrente')).toHaveTextContent('R$ 3.000,00')
    // Profit 7,000 still to receive (the owner's salary was already received).
    expect(line('Entradas a receber')).toHaveTextContent('+ R$ 7.000,00')
    // Rent 2,500 + cards 2,100
    expect(line('Saídas a pagar')).toHaveTextContent('− R$ 4.600,00')
    expect(line('Dia a dia restante')).toHaveTextContent('− R$ 900,00')
    // Savings 15% of 8,000 = 1,200, 200 already moved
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

  it('does not count the profit once received', async () => {
    renderSection(undefined, { transactionId: 'tx-1', amountCents: 700_000 })
    expect(await screen.findByLabelText('Saldo projetado no fim do mês: −R$ 3.500,00')).toBeInTheDocument()
    expect(line('Entradas a receber')).toHaveTextContent('R$ 0,00')
  })
})

describe('BudgetSection — groups', () => {
  it('shows destinado · previsto · pago · sobra per group, with help on the columns', async () => {
    renderSection()
    const fixed = await screen.findByRole('listitem', { name: 'Fixos' })
    expect(fixed).toHaveTextContent('Fixos · 28%')
    expect(within(fixed).getByText('Destinado').nextSibling).toHaveTextContent('R$ 2.240,00')
    expect(within(fixed).getByText('Previsto').nextSibling).toHaveTextContent('R$ 2.500,00')
    expect(within(fixed).getByText('Pago').nextSibling).toHaveTextContent('R$ 0,00')
    expect(within(fixed).getByText('Sobra').nextSibling).toHaveTextContent('−R$ 260,00')
    expect(within(fixed).getByText('Sobra').nextSibling).toHaveClass('tone-alert')
    expect(within(fixed).getByText('▲ R$ 260,00 acima do destinado')).toHaveClass('tone-alert')

    const daily = screen.getByRole('listitem', { name: 'Dia a dia' })
    expect(within(daily).getByText('Previsto').nextSibling).toHaveTextContent('R$ 1.500,00')
    expect(within(daily).getByText('Pago').nextSibling).toHaveTextContent('R$ 600,00')
    expect(within(daily).queryByText(/acima do destinado/)).not.toBeInTheDocument()

    const savings = screen.getByRole('listitem', { name: 'Poupança' })
    expect(within(savings).getByText('Previsto').nextSibling).toHaveTextContent('R$ 1.200,00')
    expect(within(savings).getByText('Pago').nextSibling).toHaveTextContent('R$ 200,00')

    expect(screen.getByText('Base R$ 8.000,00')).toBeInTheDocument()
    for (const name of ['Destinado', 'Previsto', 'Sobra']) {
      expect(screen.getByRole('button', { name: `Ajuda: ${name}` })).toBeInTheDocument()
    }
    fireEvent.click(screen.getByRole('button', { name: 'Ajuda: Sobra' }))
    expect(screen.getByRole('dialog', { name: 'Sobra' })).toHaveTextContent('Destinado − previsto.')
  })

  it('hides Contribuições without items and shows its % as "Não destinado"', async () => {
    renderSection()
    await screen.findByRole('listitem', { name: 'Fixos' })
    expect(screen.queryByRole('listitem', { name: 'Contribuições' })).not.toBeInTheDocument()
    expect(screen.getByText('Não destinado · 10%')).toBeInTheDocument()
    expect(screen.getByLabelText('Não destinado: R$ 800,00')).toBeInTheDocument()
  })

  it('shows Contribuições when the month has a contribution', async () => {
    renderSection([...INCOME, RENT, item({ kind: 'other_outflow', budgetGroup: 'contributions', amountCents: 80_000 })])
    const contributions = await screen.findByRole('listitem', { name: 'Contribuições' })
    expect(within(contributions).getByText('Previsto').nextSibling).toHaveTextContent('R$ 800,00')
    expect(screen.queryByText(/Não destinado/)).not.toBeInTheDocument()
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

describe('BudgetSection — "Ajustar % deste mês"', () => {
  it('saves the month percentages only when they add up to 100%', async () => {
    renderSection()
    fireEvent.click(await screen.findByRole('button', { name: 'Ajustar % deste mês' }))
    const dialog = screen.getByRole('dialog', { name: 'Ajustar % deste mês' })
    const save = within(dialog).getByRole('button', { name: 'Salvar' })
    expect(within(dialog).getByText('Total: 100%')).toBeInTheDocument()

    fireEvent.change(within(dialog).getByLabelText('Fixos (%)'), { target: { value: '30' } })
    expect(save).toBeDisabled()
    expect(within(dialog).getByText(/Total: 102% · a soma precisa dar 100% \(sobram 2%\)/)).toBeInTheDocument()

    fireEvent.change(within(dialog).getByLabelText('Cartões (%)'), { target: { value: 'x' } })
    expect(within(dialog).getByText('Use um número de 0 a 100.')).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText('Cartões (%)'), { target: { value: '22,5' } })
    fireEvent.change(within(dialog).getByLabelText('Outros (%)'), { target: { value: '0,5' } })
    expect(save).toBeEnabled()

    budgetApi.getBudgetMonth.mockResolvedValue(
      budgetMonth({ percentages: { ...DEFAULT_PERCENTAGES, fixed: 3000, cards: 2250, other: 50 }, source: 'month' }),
    )
    fireEvent.click(save)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(budgetApi.saveMonthPercentages).toHaveBeenCalledWith('household-1', MONTH, {
      ...DEFAULT_PERCENTAGES,
      fixed: 3000,
      cards: 2250,
      other: 50,
    })
    expect(await screen.findByText('Fixos · 30%')).toBeInTheDocument()
    expect(screen.getByText('Este mês usa % próprios.')).toBeInTheDocument()
  })

  it('keeps the sheet open with an error when saving fails', async () => {
    budgetApi.saveMonthPercentages.mockRejectedValueOnce(new Error('boom'))
    renderSection()
    fireEvent.click(await screen.findByRole('button', { name: 'Ajustar % deste mês' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Não foi possível salvar.')
  })

  it('a month with its own % can go back to the default', async () => {
    budgetApi.getBudgetMonth.mockResolvedValue(budgetMonth({ source: 'month' }))
    renderSection()
    fireEvent.click(await screen.findByRole('button', { name: 'Ajustar % deste mês' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Usar o planejamento padrão' }))
    await waitFor(() => expect(budgetApi.resetMonthPercentages).toHaveBeenCalledWith(MONTH))
  })

  it('a month on the default has no "Usar o planejamento padrão"', async () => {
    renderSection()
    fireEvent.click(await screen.findByRole('button', { name: 'Ajustar % deste mês' }))
    expect(screen.queryByRole('button', { name: 'Usar o planejamento padrão' })).not.toBeInTheDocument()
    expect(screen.getByText('Este mês usa o planejamento padrão.')).toBeInTheDocument()
  })
})

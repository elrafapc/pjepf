import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { currentMonth, monthLabel } from '../domain/month.ts'
import type { MonthItem } from '../domain/recurrence.ts'
import { InfoTip } from '../ui/InfoTip.tsx'

const getMonth = vi.fn()
const getHouseholdStartMonth = vi.fn()
vi.mock('../data/dashboard.ts', () => ({ getHouseholdStartMonth: () => getHouseholdStartMonth() }))
vi.mock('../data/transactions.ts', () => ({ localDate: () => '2026-12-10' }))
const listAccounts = vi.fn()
vi.mock('../data/accounts.ts', () => ({ listAccounts: () => listAccounts() }))
const edited = vi.fn()
const getCurrentHousehold = vi.fn()
vi.mock('../data/monthEntries.ts', () => ({ getMonth: (month: string) => getMonth(month) }))
vi.mock('../data/household.ts', () => ({ getCurrentHousehold: () => getCurrentHousehold() }))
const getBusinessMonth = vi.fn()
vi.mock('../data/profitDistribution.ts', () => ({ getBusinessMonth: (month: string) => getBusinessMonth(month) }))
const isMonthClosed = vi.fn()
const reopenMonth = vi.fn()
vi.mock('../data/monthClose.ts', () => ({
  isMonthClosed: (month: string) => isMonthClosed(month),
  reopenMonth: (household: string, month: string) => reopenMonth(household, month),
}))
// The button and sheet are tested in MonthClose.test.tsx.
vi.mock('../components/MonthClose.tsx', () => ({
  default: ({ closed }: { closed: boolean }) => <p>{closed ? 'heading: closed' : 'heading: open'}</p>,
}))
vi.mock('../components/IncomeSection.tsx', () => ({
  default: ({ items, month, business }: { items: MonthItem[]; month: string; business?: { distributedCents: number } }) => (
    <p>
      income {month}: {items.map((item) => item.name).join(',')}
      {business && business.distributedCents > 0 && ` distributed ${business.distributedCents}`}
    </p>
  ),
}))

vi.mock('../components/ExpenseSection.tsx', () => ({
  default: ({ items, month, addFixed }: { items: MonthItem[]; month: string; addFixed?: boolean }) => (
    <div>
      {addFixed && <p>adding a fixed expense</p>}
      <p>
        expenses {month}: {items.map((item) => item.name).join(',')}
      </p>
      <button onClick={() => edited()}>edit</button>
      <input type="checkbox" aria-label="toggle" onChange={() => edited()} />
      <InfoTip title="Fixas" text="help text" />
    </div>
  ),
}))

vi.mock('../components/CardSection.tsx', () => ({
  default: ({ month }: { month: string }) => <p>cards {month}</p>,
}))

vi.mock('../components/BudgetSection.tsx', () => ({
  default: ({ month, items, profitDistributedCents }: { month: string; items: MonthItem[]; profitDistributedCents: number }) => (
    <p>
      plan {month}: {items.map((item) => item.name).join(',')}
      {profitDistributedCents > 0 && ` distributed ${profitDistributedCents}`}
    </p>
  ),
}))

const { default: Month } = await import('./Month.tsx')

// Fake values only.
const household = { id: 'household-1', name: 'Casa' }

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/mes/:month?" element={<Month />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  getMonth.mockReset().mockImplementation(async (month: string) => [{ name: `item-${month}` }])
  getCurrentHousehold.mockReset().mockResolvedValue(household)
  getHouseholdStartMonth.mockReset().mockResolvedValue('2000-01-01')
  isMonthClosed.mockReset().mockResolvedValue(false)
  edited.mockReset()
  listAccounts.mockReset().mockResolvedValue([
    { type: 'business', name: 'Conta PJ', bank: 'Banco PJ', color: 'indigo' },
    { type: 'checking', name: 'Conta corrente', bank: null, color: null },
  ])
  reopenMonth.mockReset().mockImplementation(async () => {
    isMonthClosed.mockResolvedValue(false)
  })
  getBusinessMonth.mockReset().mockResolvedValue({ account: null, balanceCents: null, distributions: [], distributedCents: 0 })
})

describe('Month', () => {
  it('opens the current month by default', async () => {
    renderAt('/mes')
    const month = currentMonth()
    expect(screen.getByRole('heading', { name: `Mês de ${monthLabel(month)}` })).toBeInTheDocument()
    expect(await screen.findByText(`income ${month}: item-${month}`)).toBeInTheDocument()
  })

  it('opens the tab named in "?aba=" (links from the account statement)', async () => {
    renderAt('/mes/2026-03?aba=saidas')
    expect(await screen.findByText('expenses 2026-03-01: item-2026-03-01')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Saídas' })).toHaveAttribute('aria-selected', 'true')
  })

  it("passes the month's Conta PJ distributions to Entradas and Plano", async () => {
    getBusinessMonth.mockImplementation(async (month: string) => ({
      account: null,
      balanceCents: null,
      distributions: [],
      distributedCents: month === '2026-03-01' ? 400000 : 0,
    }))
    renderAt('/mes/2026-03')
    expect(await screen.findByText('income 2026-03-01: item-2026-03-01 distributed 400000')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Plano' }))
    expect(await screen.findByText('plan 2026-03-01: item-2026-03-01 distributed 400000')).toBeInTheDocument()
  })

  it('opens the month from the URL', async () => {
    renderAt('/mes/2026-03')
    expect(screen.getByRole('heading', { name: 'Mês de mar/2026' })).toBeInTheDocument()
    expect(await screen.findByText('income 2026-03-01: item-2026-03-01')).toBeInTheDocument()
  })

  it('falls back to the current month on an invalid URL', () => {
    renderAt('/mes/2026-13')
    expect(screen.getByRole('heading', { name: `Mês de ${monthLabel(currentMonth())}` })).toBeInTheDocument()
  })

  it('navigates to the previous and next month, across years', async () => {
    renderAt('/mes/2026-12')
    fireEvent.click(screen.getByRole('button', { name: 'Próximo mês' }))
    expect(screen.getByRole('heading', { name: 'Mês de jan/2027' })).toBeInTheDocument()
    expect(await screen.findByText('income 2027-01-01: item-2027-01-01')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    expect(screen.getByRole('heading', { name: 'Mês de nov/2026' })).toBeInTheDocument()
    expect(await screen.findByText('income 2026-11-01: item-2026-11-01')).toBeInTheDocument()
  })

  it('tells a user without a household', async () => {
    getCurrentHousehold.mockResolvedValue(null)
    renderAt('/mes/2026-03')
    expect(await screen.findByText('Sua conta ainda não faz parte de um domicílio.')).toBeInTheDocument()
  })

  it('shows an error and retries', async () => {
    getMonth.mockRejectedValueOnce(new Error('boom'))
    renderAt('/mes/2026-03')
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o mês.')
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('income 2026-03-01: item-2026-03-01')).toBeInTheDocument()
  })

  it('retries the household after it failed', async () => {
    getCurrentHousehold.mockRejectedValueOnce(new Error('boom'))
    renderAt('/mes/2026-03')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('income 2026-03-01: item-2026-03-01')).toBeInTheDocument()
    expect(getCurrentHousehold).toHaveBeenCalledTimes(2)
  })

  it('picks a month from the month sheet', async () => {
    renderAt('/mes/2026-03')
    fireEvent.click(screen.getByRole('button', { name: 'Escolher mês, atual mar/2026' }))
    fireEvent.click(screen.getByRole('button', { name: 'ago/2026' }))
    expect(screen.getByRole('heading', { name: 'Mês de ago/2026' })).toBeInTheDocument()
    expect(await screen.findByText('income 2026-08-01: item-2026-08-01')).toBeInTheDocument()
  })

  it('shows the month outflows on the Saídas tab, and keeps the tab across months', async () => {
    renderAt('/mes/2026-03')
    fireEvent.click(screen.getByRole('tab', { name: 'Saídas' }))
    expect(await screen.findByText('expenses 2026-03-01: item-2026-03-01')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Próximo mês' }))
    expect(await screen.findByText('expenses 2026-04-01: item-2026-04-01')).toBeInTheDocument()
  })

  it('shows load errors on the Saídas tab too', async () => {
    getMonth.mockRejectedValueOnce(new Error('boom'))
    renderAt('/mes/2026-03')
    fireEvent.click(screen.getByRole('tab', { name: 'Saídas' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o mês.')
  })

  it('has four tabs; Cartões shows the statements due that month, Plano the budget', async () => {
    renderAt('/mes/2026-03')
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent)
    expect(tabs).toEqual(['Entradas', 'Saídas', 'Cartões', 'Plano'])
    expect(await screen.findByText('income 2026-03-01: item-2026-03-01')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Cartões' }))
    expect(screen.getByRole('tabpanel', { name: 'Cartões' })).toHaveTextContent('cards 2026-03-01')
    fireEvent.click(screen.getByRole('tab', { name: 'Plano' }))
    expect(screen.getByRole('tabpanel', { name: 'Plano' })).toHaveTextContent(
      'plan 2026-03-01: item-2026-03-01',
    )
  })

  it('opens the Cartões tab from "?aba=cartoes"', async () => {
    renderAt('/mes/2027-01?aba=cartoes')
    expect(await screen.findByText('cards 2027-01-01')).toBeInTheDocument()
  })

  it('blocks every change in a closed month, with a notice', async () => {
    isMonthClosed.mockResolvedValue(true)
    renderAt('/mes/2026-03?aba=saidas')
    await screen.findByText('expenses 2026-03-01: item-2026-03-01')
    expect(screen.getByText('heading: closed')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'edit' }))
    const notice = within(screen.getByRole('dialog', { name: 'Mês fechado' }))
    expect(notice.getByText('Mês fechado. Reabra para editar.')).toBeInTheDocument()
    fireEvent.click(notice.getByRole('button', { name: 'Cancelar' }))

    fireEvent.click(screen.getByRole('checkbox', { name: 'toggle' }))
    expect(screen.getByRole('dialog', { name: 'Mês fechado' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'toggle' })).not.toBeChecked()
    expect(edited).not.toHaveBeenCalled()
  })

  it('still opens help in a closed month', async () => {
    isMonthClosed.mockResolvedValue(true)
    renderAt('/mes/2026-03?aba=saidas')
    fireEvent.click(await screen.findByRole('button', { name: 'Ajuda: Fixas' }))
    const help = within(screen.getByRole('dialog', { name: 'Fixas' }))
    fireEvent.click(help.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('reopens from the notice and then allows editing', async () => {
    isMonthClosed.mockResolvedValue(true)
    renderAt('/mes/2026-03?aba=saidas')
    fireEvent.click(await screen.findByRole('button', { name: 'edit' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reabrir mês' }))
    expect(await screen.findByText('heading: open')).toBeInTheDocument()
    expect(reopenMonth).toHaveBeenCalledWith('household-1', '2026-03-01')
    fireEvent.click(screen.getByRole('button', { name: 'edit' }))
    expect(edited).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('does not ask or flag anything on an open month', async () => {
    renderAt('/mes/2026-03?aba=saidas')
    await screen.findByText('expenses 2026-03-01: item-2026-03-01')
    expect(screen.getByText('heading: open')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'edit' }))
    expect(edited).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it("tints each tab with its account's color", async () => {
    renderAt('/mes/2026-03')
    await screen.findByText('income 2026-03-01: item-2026-03-01')
    const accents = screen.getAllByRole('tab').map((tab) => tab.getAttribute('data-accent'))
    // Entradas = Conta PJ's own color; Saídas = checking (no color saved: red); Cartões neutral; Plano pine.
    expect(accents).toEqual(['indigo', 'red', 'neutral', 'pine'])
  })

  it.each([
    ['Entradas', 'Lançando na Conta PJ · Banco PJ', 'indigo'],
    ['Saídas', 'Lançando na Conta corrente', 'red'],
    ['Cartões', 'Lançando nos cartões', 'neutral'],
    ['Plano', 'Planejamento do mês', 'pine'],
  ])('%s says where it posts, in the same color', async (tab, caption, accent) => {
    renderAt('/mes/2026-03')
    await screen.findByText('income 2026-03-01: item-2026-03-01')
    fireEvent.click(screen.getByRole('tab', { name: tab }))
    expect(screen.getByText(caption).parentElement).toHaveAttribute('data-accent', accent)
  })
})

describe('before the household\'s first month', () => {
  it('shows "Sem dados neste mês" instead of the plan', async () => {
    getHouseholdStartMonth.mockResolvedValue('2026-12-01')
    renderAt('/mes/2026-11?aba=plano')
    expect(await screen.findByText('Sem dados neste mês')).toBeInTheDocument()
    expect(screen.queryByText(/^plan 2026-11-01/)).not.toBeInTheDocument()
  })

  it('shows the plan from the first month on', async () => {
    getHouseholdStartMonth.mockResolvedValue('2026-12-01')
    renderAt('/mes/2026-12?aba=plano')
    expect(await screen.findByText(/^plan 2026-12-01/)).toBeInTheDocument()
  })
})

describe('"?abrir=" from hints and first steps (ADR-051)', () => {
  it('asks Saídas for a new fixed expense', async () => {
    renderAt('/mes/2026-12?aba=saidas&abrir=fixa')
    expect(await screen.findByText('adding a fixed expense')).toBeInTheDocument()
  })

  it('a closed month says so instead, and lets the notice be closed', async () => {
    isMonthClosed.mockResolvedValue(true)
    renderAt('/mes/2026-12?aba=saidas&abrir=fixa')
    expect(await screen.findByRole('dialog', { name: 'Mês fechado' })).toBeInTheDocument()
    expect(screen.queryByText('adding a fixed expense')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the tab when the month changes', async () => {
    renderAt('/mes/2026-03?aba=saidas')
    await screen.findByText(/^expenses 2026-03-01/)
    fireEvent.click(screen.getByRole('button', { name: /Próximo mês/ }))
    expect(await screen.findByText(/^expenses 2026-04-01/)).toBeInTheDocument()
  })
})

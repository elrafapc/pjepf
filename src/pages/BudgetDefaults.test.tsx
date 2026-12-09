import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BudgetGroup } from '../domain/budget.ts'
import type { MonthItem } from '../domain/recurrence.ts'

const budgetApi = vi.hoisted(() => ({
  listBudgetGroups: vi.fn(),
  saveGroupDefaults: vi.fn(),
  createBudgetGroup: vi.fn(),
  renameBudgetGroup: vi.fn(),
  archiveBudgetGroup: vi.fn(),
}))
const getCurrentHousehold = vi.hoisted(() => vi.fn())
const getMonth = vi.hoisted(() => vi.fn())
vi.mock('../data/budget.ts', () => budgetApi)
vi.mock('../data/household.ts', () => ({ getCurrentHousehold }))
vi.mock('../data/monthEntries.ts', () => ({ getMonth }))

const { default: BudgetDefaults } = await import('./BudgetDefaults.tsx')

// Fake values only.
const household = { id: 'household-1', name: 'Casa' }

const group = (id: string, name: string, kind: BudgetGroup['kind'], type: 'percent' | 'amount', value: number, sort: number): BudgetGroup => ({
  id,
  name,
  kind,
  defaultValue: { type, value },
  sort,
  archived: false,
})
const GROUPS = [
  group('g-fixos', 'Fixos', 'items', 'percent', 3060, 1),
  group('g-cartoes', 'Cartões', 'cards', 'percent', 1260, 2),
  group('g-dia', 'Dia a dia', 'daily', 'amount', 600_000, 3),
  group('g-poupanca', 'Poupança', 'savings', 'percent', 3520, 4),
  group('g-outros', 'Outros', 'items', 'percent', 0, 5),
  { ...group('g-velho', 'Velho', 'items', 'percent', 1000, 6), archived: true },
]

/** A month whose planned personal income is R$ 27.814,10. */
const MONTH_ITEMS = [{ kind: 'business_revenue', amountCents: 2_781_410, isOwnerSalary: false } as MonthItem]

function renderPage() {
  return render(
    <MemoryRouter>
      <BudgetDefaults />
    </MemoryRouter>,
  )
}

function row(name: string) {
  return within(screen.getByRole('listitem', { name }))
}

beforeEach(() => {
  vi.clearAllMocks()
  getCurrentHousehold.mockResolvedValue(household)
  getMonth.mockResolvedValue(MONTH_ITEMS)
  budgetApi.listBudgetGroups.mockResolvedValue(GROUPS)
  for (const fn of [budgetApi.saveGroupDefaults, budgetApi.createBudgetGroup, budgetApi.renameBudgetGroup, budgetApi.archiveBudgetGroup]) {
    fn.mockResolvedValue(undefined)
  }
})

describe('BudgetDefaults', () => {
  it('shows each default in its unit, the other unit from the month base, and the total', async () => {
    renderPage()
    expect(await screen.findByLabelText('Fixos em %')).toHaveValue('30,6')
    expect(await screen.findByText(/^Base de .+: R\$ 27\.814,10$/)).toBeInTheDocument()
    expect(row('Fixos').getByText('= R$ 8.511,11')).toBeInTheDocument()
    expect(row('Cartões').getByText('= R$ 3.504,58')).toBeInTheDocument()
    expect(screen.getByLabelText('Dia a dia em R$')).toHaveValue('R$ 6.000,00')
    expect(row('Dia a dia').getByText('= 21,6%')).toBeInTheDocument()
    expect(row('Poupança').getByText('= R$ 9.790,56')).toBeInTheDocument()
    expect(row('Dia a dia').getByRole('radio', { name: 'R$' })).toHaveAttribute('aria-checked', 'true')
    // 8.511,11 + 3.504,58 + 6.000,00 + 9.790,56 = 27.806,25 of 27.814,10
    expect(screen.getByText('Total 99,9% de R$ 27.814,10')).toBeInTheDocument()
    expect(screen.queryByRole('listitem', { name: 'Velho' })).not.toBeInTheDocument()
  })

  it('switches a group between % and R$ and saves every default', async () => {
    renderPage()
    await screen.findByText('= 21,6%')
    fireEvent.click(row('Dia a dia').getByRole('radio', { name: '%' }))
    expect(screen.getByLabelText('Dia a dia em %')).toHaveValue('21,6')
    fireEvent.click(row('Fixos').getByRole('radio', { name: 'R$' }))
    expect(screen.getByLabelText('Fixos em R$')).toHaveValue('R$ 8.511,11')
    fireEvent.change(screen.getByLabelText('Fixos em R$'), { target: { value: 'R$ 9.000,000' } })
    fireEvent.change(screen.getByLabelText('Outros em %'), { target: { value: '2,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(budgetApi.saveGroupDefaults).toHaveBeenCalledWith([
        { groupId: 'g-fixos', value: { type: 'amount', value: 9_000_000 } },
        { groupId: 'g-cartoes', value: { type: 'percent', value: 1260 } },
        { groupId: 'g-dia', value: { type: 'percent', value: 2160 } },
        { groupId: 'g-poupanca', value: { type: 'percent', value: 3520 } },
        { groupId: 'g-outros', value: { type: 'percent', value: 250 } },
      ]),
    )
    expect(await screen.findByRole('status')).toHaveTextContent('Planejamento salvo.')
  })

  it('refuses a percent with two decimals', async () => {
    renderPage()
    fireEvent.change(await screen.findByLabelText('Fixos em %'), { target: { value: '30,65' } })
    expect(screen.getByText('Use um número de 0 a 100, com até uma casa decimal.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
  })

  it('adds a custom group with an R$ default', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar grupo' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Novo grupo' }))
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Escola' } })
    fireEvent.click(sheet.getByRole('radio', { name: 'R$' }))
    fireEvent.change(sheet.getByLabelText('Escola em R$'), { target: { value: '50000' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(budgetApi.createBudgetGroup).toHaveBeenCalledWith('household-1', {
        name: 'Escola',
        defaultValue: { type: 'amount', value: 50_000 },
      }),
    )
    await waitFor(() => expect(budgetApi.listBudgetGroups).toHaveBeenCalledTimes(2))
  })

  it('renames and archives a group of items', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Outros' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Editar Outros' }))
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Diversos' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(budgetApi.renameBudgetGroup).toHaveBeenCalledWith('g-outros', 'Diversos'))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Editar Outros' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Arquivar grupo' }))
    await waitFor(() => expect(budgetApi.archiveBudgetGroup).toHaveBeenCalledWith('g-outros'))
  })

  it('Cartões, Dia a dia and Poupança cannot be archived', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Poupança' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Editar Poupança' }))
    expect(sheet.getByText('Este grupo não pode ser arquivado.')).toBeInTheDocument()
    expect(sheet.queryByRole('button', { name: 'Arquivar grupo' })).not.toBeInTheDocument()
  })

  it('shows an error when saving fails', async () => {
    budgetApi.saveGroupDefaults.mockRejectedValueOnce(new Error('boom'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar.')
  })

  it('shows a load error with retry', async () => {
    budgetApi.listBudgetGroups.mockRejectedValueOnce(new Error('boom'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o planejamento.')
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByLabelText('Fixos em %')).toBeInTheDocument()
  })
})

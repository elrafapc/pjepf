import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PERCENTAGES } from '../domain/budget.ts'

const budgetApi = vi.hoisted(() => ({ getDefaultPercentages: vi.fn(), saveDefaultPercentages: vi.fn() }))
const getCurrentHousehold = vi.hoisted(() => vi.fn())
vi.mock('../data/budget.ts', () => budgetApi)
vi.mock('../data/household.ts', () => ({ getCurrentHousehold }))

const { default: BudgetDefaults } = await import('./BudgetDefaults.tsx')

// Fake values only.
const household = { id: 'household-1', name: 'Casa', envelopeCents: 600_000 }

function renderPage() {
  return render(
    <MemoryRouter>
      <BudgetDefaults />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  getCurrentHousehold.mockResolvedValue(household)
  budgetApi.getDefaultPercentages.mockResolvedValue({ percentages: { ...DEFAULT_PERCENTAGES }, source: 'default' })
  budgetApi.saveDefaultPercentages.mockResolvedValue(undefined)
})

describe('BudgetDefaults', () => {
  it('shows the six groups with the default percentages', async () => {
    renderPage()
    expect(await screen.findByLabelText('Fixos (%)')).toHaveValue('28')
    expect(screen.getByLabelText('Cartões (%)')).toHaveValue('25')
    expect(screen.getByLabelText('Dia a dia (%)')).toHaveValue('22')
    expect(screen.getByLabelText('Contribuições (%)')).toHaveValue('10')
    expect(screen.getByLabelText('Poupança (%)')).toHaveValue('15')
    expect(screen.getByLabelText('Outros (%)')).toHaveValue('0')
    expect(screen.getByText('Total: 100%')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Mais' })).toHaveAttribute('href', '/mais')
  })

  it('saves the household default when the sum is 100%', async () => {
    renderPage()
    const savings = await screen.findByLabelText('Poupança (%)')
    fireEvent.change(savings, { target: { value: '20' } })
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
    expect(screen.getByText(/sobram 5%/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Dia a dia (%)'), { target: { value: '17' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(budgetApi.saveDefaultPercentages).toHaveBeenCalledWith('household-1', {
        ...DEFAULT_PERCENTAGES,
        daily: 1700,
        savings: 2000,
      }),
    )
    expect(await screen.findByRole('status')).toHaveTextContent('Planejamento salvo.')
  })

  it('shows an error when saving fails', async () => {
    budgetApi.saveDefaultPercentages.mockRejectedValueOnce(new Error('boom'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar.')
  })

  it('shows a load error with retry', async () => {
    budgetApi.getDefaultPercentages.mockRejectedValueOnce(new Error('boom'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o planejamento.')
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByLabelText('Fixos (%)')).toBeInTheDocument()
  })

  it('says so when the user has no household', async () => {
    getCurrentHousehold.mockResolvedValue(null)
    renderPage()
    expect(await screen.findByText('Sua conta ainda não faz parte de um domicílio.')).toBeInTheDocument()
  })
})

import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { currentMonth, monthLabel } from '../domain/month.ts'
import type { MonthItem } from '../domain/recurrence.ts'

const getMonth = vi.fn()
const getCurrentHousehold = vi.fn()
vi.mock('../data/monthEntries.ts', () => ({ getMonth: (month: string) => getMonth(month) }))
vi.mock('../data/household.ts', () => ({ getCurrentHousehold: () => getCurrentHousehold() }))
vi.mock('../components/IncomeSection.tsx', () => ({
  default: ({ items, month }: { items: MonthItem[]; month: string }) => (
    <p>
      income {month}: {items.map((item) => item.name).join(',')}
    </p>
  ),
}))

const { default: Month } = await import('./Month.tsx')

// Fake values only.
const household = { id: 'household-1', name: 'Casa', titheBase: 'personal_income', envelopeCents: 600000 }

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/mes/:month?" element={<Month />} />
        <Route path="/" element={<p>home</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  getMonth.mockReset().mockImplementation(async (month: string) => [{ name: `item-${month}` }])
  getCurrentHousehold.mockReset().mockResolvedValue(household)
})

describe('Month', () => {
  it('opens the current month by default', async () => {
    renderAt('/mes')
    const month = currentMonth()
    expect(screen.getByRole('heading', { name: monthLabel(month) })).toBeInTheDocument()
    expect(await screen.findByText(`income ${month}: item-${month}`)).toBeInTheDocument()
  })

  it('opens the month from the URL', async () => {
    renderAt('/mes/2026-03')
    expect(screen.getByRole('heading', { name: 'mar/2026' })).toBeInTheDocument()
    expect(await screen.findByText('income 2026-03-01: item-2026-03-01')).toBeInTheDocument()
  })

  it('falls back to the current month on an invalid URL', () => {
    renderAt('/mes/2026-13')
    expect(screen.getByRole('heading', { name: monthLabel(currentMonth()) })).toBeInTheDocument()
  })

  it('navigates to the previous and next month, across years', async () => {
    renderAt('/mes/2026-12')
    fireEvent.click(screen.getByRole('link', { name: 'Próximo mês' }))
    expect(screen.getByRole('heading', { name: 'jan/2027' })).toBeInTheDocument()
    expect(await screen.findByText('income 2027-01-01: item-2027-01-01')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Mês anterior' }))
    fireEvent.click(screen.getByRole('link', { name: 'Mês anterior' }))
    expect(screen.getByRole('heading', { name: 'nov/2026' })).toBeInTheDocument()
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

  it('links back home', () => {
    renderAt('/mes/2026-03')
    fireEvent.click(screen.getByRole('link', { name: 'Início' }))
    expect(screen.getByText('home')).toBeInTheDocument()
  })
})

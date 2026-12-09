import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ getCurrentHousehold: vi.fn(), updateEnvelope: vi.fn() }))
vi.mock('../data/household.ts', () => api)

const { default: HouseholdSettings } = await import('./HouseholdSettings.tsx')

// Fake values only.
const household = { id: 'household-1', name: 'Casa', envelopeCents: 600000 }

function renderPage() {
  return render(
    <MemoryRouter>
      <HouseholdSettings />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getCurrentHousehold.mockResolvedValue(household)
  api.updateEnvelope.mockImplementation(async (_id: string, envelopeCents: number) => ({ ...household, envelopeCents }))
})

describe('HouseholdSettings', () => {
  it('shows only the envelope, with a way back to Mais', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Configurações do lar' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Mais' })).toHaveAttribute('href', '/mais')
    expect(await screen.findByLabelText('Envelope do mês')).toHaveValue('R$ 6.000,00')
    expect(screen.queryByText(/dízimo/i)).not.toBeInTheDocument()
  })

  it('saves a new envelope', async () => {
    renderPage()
    fireEvent.change(await screen.findByLabelText('Envelope do mês'), { target: { value: '450000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(api.updateEnvelope).toHaveBeenCalledWith('household-1', 450000))
    expect(await screen.findByRole('status')).toHaveTextContent('Envelope salvo.')
  })

  it('shows an error when saving fails', async () => {
    api.updateEnvelope.mockRejectedValue(new Error('boom'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar.')
  })

  it('retries when loading fails', async () => {
    api.getCurrentHousehold.mockRejectedValueOnce(new Error('boom'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByLabelText('Envelope do mês')).toBeInTheDocument()
  })

  it('says when the account has no household', async () => {
    api.getCurrentHousehold.mockResolvedValue(null)
    renderPage()
    expect(await screen.findByText('Sua conta ainda não faz parte de um domicílio.')).toBeInTheDocument()
  })
})

import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ getCurrentHousehold: vi.fn(), getIncomeProfile: vi.fn(), saveIncomeProfile: vi.fn() }))
vi.mock('../data/household.ts', () => ({ getCurrentHousehold: api.getCurrentHousehold }))
vi.mock('../data/profile.ts', () => ({ getIncomeProfile: api.getIncomeProfile, saveIncomeProfile: api.saveIncomeProfile }))

const { default: IncomeProfile } = await import('./IncomeProfile.tsx')

const renderPage = () =>
  render(
    <MemoryRouter>
      <IncomeProfile />
    </MemoryRouter>,
  )
const option = (name: RegExp) => screen.findByRole('radio', { name })
const save = () => screen.getByRole('button', { name: 'Salvar' })

beforeEach(() => {
  api.getCurrentHousehold.mockReset().mockResolvedValue({ id: 'h1', name: 'Casa' })
  api.getIncomeProfile.mockReset().mockResolvedValue('clt')
  api.saveIncomeProfile.mockReset().mockResolvedValue({ createdBusinessAccount: false })
})

describe('Perfil de renda', () => {
  it('shows the current profile, with nothing to save', async () => {
    renderPage()
    expect(await option(/^Salário/)).toHaveAttribute('aria-checked', 'true')
    expect(save()).toBeDisabled()
  })

  it('switching to CNPJ saves right away and says the Conta PJ was created', async () => {
    api.saveIncomeProfile.mockResolvedValue({ createdBusinessAccount: true })
    renderPage()
    fireEvent.click(await option(/^Empresa/))
    fireEvent.click(save())
    expect(await screen.findByText(/A Conta PJ foi criada/)).toBeInTheDocument()
    expect(api.saveIncomeProfile).toHaveBeenCalledWith('h1', 'cnpj')
  })

  it.each(['cnpj', 'both'])('leaving %s for salary only explains first', async (from) => {
    api.getIncomeProfile.mockResolvedValue(from)
    renderPage()
    fireEvent.click(await option(/^Salário/))
    fireEvent.click(save())
    const dialog = within(screen.getByRole('dialog', { name: 'Esconder a parte da empresa?' }))
    expect(dialog.getByText(/Nada é apagado/)).toBeInTheDocument()
    expect(api.saveIncomeProfile).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: 'Esconder e salvar' }))
    expect(await screen.findByText('✓ Perfil salvo.')).toBeInTheDocument()
    expect(api.saveIncomeProfile).toHaveBeenCalledWith('h1', 'clt')
  })

  it('cancelling the explanation changes nothing', async () => {
    api.getIncomeProfile.mockResolvedValue('cnpj')
    renderPage()
    fireEvent.click(await option(/^Salário/))
    fireEvent.click(save())
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(api.saveIncomeProfile).not.toHaveBeenCalled()
  })

  it('says when saving failed', async () => {
    api.saveIncomeProfile.mockRejectedValue(new Error('offline'))
    renderPage()
    fireEvent.click(await option(/^Os dois/))
    fireEvent.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar')
  })
})

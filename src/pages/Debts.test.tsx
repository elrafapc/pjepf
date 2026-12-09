import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ listDebts: vi.fn(), listAllBalances: vi.fn(), createDebt: vi.fn() }))
const getCurrentHousehold = vi.fn()
vi.mock('../data/debts.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data/debts.ts')>()),
  ...api,
}))
vi.mock('../data/household.ts', () => ({ getCurrentHousehold: () => getCurrentHousehold() }))

const { default: Debts } = await import('./Debts.tsx')

// Fake values only.
const household = { id: 'household-1', name: 'Casa' }
const debt = (id: string, name: string, overrides: Record<string, unknown> = {}) => ({
  id,
  householdId: household.id,
  name,
  creditor: null,
  originalCents: 100_000_00,
  startMonth: '2026-01-01',
  installmentCents: null,
  installmentCount: null,
  archived: false,
  ...overrides,
})
const balance = (debtId: string, month: string, balanceCents: number) => ({ id: `${debtId}-${month}`, debtId, month, balanceCents })

function renderPage() {
  return render(
    <MemoryRouter>
      <Debts />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  getCurrentHousehold.mockResolvedValue(household)
  api.listDebts.mockResolvedValue([
    debt('d1', 'Financiamento', { creditor: 'Banco Teste' }),
    debt('d2', 'Empréstimo', { originalCents: 10_000_00 }),
    debt('d3', 'Carro', { archived: true, originalCents: 20_000_00 }),
  ])
  api.listAllBalances.mockResolvedValue([
    balance('d1', '2026-01-01', 90_000_00),
    balance('d1', '2026-03-01', 62_500_00),
    balance('d3', '2026-02-01', 0),
  ])
  api.createDebt.mockResolvedValue({})
})

describe('Debts', () => {
  it('lists each debt with what is owed, % paid and the last update', async () => {
    renderPage()
    const open = within(await screen.findByRole('region', { name: 'Em aberto' }))
    const financing = open.getByRole('link', { name: 'Abrir Financiamento' })
    expect(financing).toHaveAttribute('href', '/mais/dividas/d1')
    expect(within(financing).getByText('R$ 62.500,00')).toBeInTheDocument()
    expect(within(financing).getByText(/Credor: Banco Teste · 37,5% pago · Atualizado em mar\/2026/)).toBeInTheDocument()
    // No update yet: the original amount is owed and nothing is paid.
    const loan = open.getByRole('link', { name: 'Abrir Empréstimo' })
    expect(within(loan).getByText('R$ 10.000,00')).toBeInTheDocument()
    expect(within(loan).getByText(/0,0% pago · Sem saldo informado/)).toBeInTheDocument()
  })

  it('lists paid-off debts apart, under Quitadas', async () => {
    renderPage()
    const paid = within(await screen.findByRole('region', { name: 'Quitadas' }))
    expect(paid.getByRole('link', { name: 'Abrir Carro' })).toBeInTheDocument()
    expect(paid.getByText(/100,0% pago/)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Em aberto' })).queryByText('Carro')).not.toBeInTheDocument()
  })

  it('explains the screen in an InfoTip and links back to Mais', async () => {
    renderPage()
    await screen.findByRole('region', { name: 'Em aberto' })
    expect(screen.getByRole('link', { name: 'Mais' })).toHaveAttribute('href', '/mais')
    fireEvent.click(screen.getByRole('button', { name: 'Ajuda: Dívidas' }))
    expect(screen.getByText('Dívidas pagas fora do cartão. Atualize o saldo devedor todo mês pelo extrato do banco.')).toBeInTheDocument()
  })

  it('creates a debt in a sheet and reloads', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Nova dívida' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Nova dívida' }))
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Apartamento' } })
    fireEvent.change(sheet.getByLabelText('Credor'), { target: { value: 'Banco Teste' } })
    fireEvent.change(sheet.getByLabelText('Valor original'), { target: { value: '30000000' } })
    fireEvent.change(sheet.getByLabelText('Mês de início'), { target: { value: '2026-01-01' } })
    fireEvent.change(sheet.getByLabelText('Valor da parcela'), { target: { value: '250000' } })
    fireEvent.change(sheet.getByLabelText('Número de parcelas'), { target: { value: '120' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(api.createDebt).toHaveBeenCalledWith('household-1', {
        name: 'Apartamento',
        creditor: 'Banco Teste',
        originalCents: 30_000_000,
        startMonth: '2026-01-01',
        installmentCents: 250_000,
        installmentCount: 120,
      }),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.listDebts).toHaveBeenCalledTimes(2)
  })

  it('needs a name and an original amount; installments are optional', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Nova dívida' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Nova dívida' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    expect(sheet.getByText('Informe o nome.')).toBeInTheDocument()
    expect(sheet.getByText('Informe o valor original.')).toBeInTheDocument()
    expect(api.createDebt).not.toHaveBeenCalled()

    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Carro' } })
    fireEvent.change(sheet.getByLabelText('Valor original'), { target: { value: '1000000' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(api.createDebt).toHaveBeenCalledWith(
        'household-1',
        expect.objectContaining({ name: 'Carro', originalCents: 1_000_000, installmentCents: null, installmentCount: null }),
      ),
    )
  })

  it('shows an error and keeps the sheet when saving fails', async () => {
    api.createDebt.mockRejectedValue(new Error('boom'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Nova dívida' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Nova dívida' }))
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Carro' } })
    fireEvent.change(sheet.getByLabelText('Valor original'), { target: { value: '1000000' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    expect(await sheet.findByRole('alert')).toHaveTextContent('Não foi possível salvar')
  })

  it('offers a retry when loading fails', async () => {
    api.listDebts.mockRejectedValueOnce(new Error('boom'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('region', { name: 'Em aberto' })).toBeInTheDocument()
  })
})

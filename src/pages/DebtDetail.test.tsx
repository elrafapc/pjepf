import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getDebt: vi.fn(),
  listBalances: vi.fn(),
  listPayments: vi.fn(),
  createBalance: vi.fn(),
  updateBalance: vi.fn(),
  deleteBalance: vi.fn(),
  updateDebt: vi.fn(),
  setDebtArchived: vi.fn(),
}))
vi.mock('../data/debts.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data/debts.ts')>()),
  ...api,
}))

const { default: DebtDetail } = await import('./DebtDetail.tsx')
const { DebtBalanceExistsError } = await import('../data/debts.ts')

// Fake values only.
const debt = {
  id: 'd1',
  householdId: 'household-1',
  name: 'Financiamento',
  creditor: 'Banco Teste',
  originalCents: 100_000_00,
  startMonth: '2026-01-01',
  installmentCents: 2_500_00,
  installmentCount: 40,
  archived: false,
}
const balance = (month: string, balanceCents: number) => ({ id: `b-${month}`, debtId: 'd1', month, balanceCents })
const payment = (id: string, date: string) => ({
  id,
  description: 'Parcela do financiamento',
  date,
  amountCents: -2_500_00,
  debtId: 'd1',
})

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/mais/dividas/d1']}>
      <Routes>
        <Route path="/mais/dividas/:id" element={<DebtDetail />} />
      </Routes>
    </MemoryRouter>,
  )
}

const card = (title: string) => within(screen.getByRole('region', { name: title }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-06-15T12:00:00'))
  api.getDebt.mockResolvedValue(debt)
  api.listBalances.mockResolvedValue([
    balance('2026-01-01', 100_000_00),
    balance('2026-02-01', 90_000_00),
    balance('2026-03-01', 80_000_00),
  ])
  api.listPayments.mockResolvedValue([payment('t2', '2026-03-10'), payment('t1', '2026-02-10')])
  for (const fn of [api.createBalance, api.updateBalance, api.deleteBalance, api.updateDebt, api.setDebtArchived]) fn.mockResolvedValue({})
})

afterEach(() => vi.useRealTimers())

describe('DebtDetail', () => {
  it('shows what is owed, % paid, original amount, installments and the last update', async () => {
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Financiamento' })).toBeInTheDocument()
    const owed = card('Saldo devedor')
    expect(owed.getByText('R$ 80.000,00')).toBeInTheDocument()
    expect(owed.getByText('20,0% pago')).toBeInTheDocument()
    expect(owed.getByText(/Valor original: R\$ 100.000,00 · Último saldo: mar\/2026/)).toBeInTheDocument()
    expect(owed.getByText(/Credor: Banco Teste · Início: jan\/2026 · 40× de R\$ 2.500,00/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Dívidas' })).toHaveAttribute('href', '/mais/dividas')
  })

  it('estimates the payoff from the average monthly reduction', async () => {
    renderPage()
    await screen.findByRole('region', { name: 'Ritmo' })
    // 100.000 → 80.000 over 2 months = 10.000/month; 80.000 left → 8 months after mar/2026.
    expect(card('Ritmo').getByText('No ritmo atual, quitada em ~8 meses (nov/2026)')).toBeInTheDocument()
    expect(card('Ritmo').getByText('Redução média de R$ 10.000,00 por mês nos últimos 3 saldos.')).toBeInTheDocument()
  })

  it('asks for a second balance before estimating', async () => {
    api.listBalances.mockResolvedValue([balance('2026-01-01', 100_000_00)])
    renderPage()
    expect(await screen.findByText('Informe pelo menos dois saldos para estimar o ritmo.')).toBeInTheDocument()
  })

  it('says when the balance did not fall', async () => {
    api.listBalances.mockResolvedValue([balance('2026-01-01', 100_000_00), balance('2026-02-01', 100_000_00)])
    renderPage()
    expect(await screen.findByText('O saldo não caiu nos últimos saldos informados.')).toBeInTheDocument()
  })

  it('draws the evolution as an SVG with a text alternative, and lists the balances newest first', async () => {
    renderPage()
    const chart = await screen.findByRole('img', { name: /Evolução do saldo devedor: jan\/2026 R\$ 100.000,00, mar\/2026 R\$ 80.000,00/ })
    expect(chart.tagName.toLowerCase()).toBe('svg')
    expect(chart.querySelectorAll('circle')).toHaveLength(3)
    const rows = card('Saldos informados').getAllByRole('button').map((row) => row.getAttribute('aria-label'))
    expect(rows.slice(0, 3)).toEqual([
      'Editar saldo de mar/2026, R$ 80.000,00',
      'Editar saldo de fev/2026, R$ 90.000,00',
      'Editar saldo de jan/2026, R$ 100.000,00',
    ])
  })

  it('lists the payments linked to the debt with their total', async () => {
    renderPage()
    await screen.findByRole('region', { name: 'Pagamentos' })
    const payments = card('Pagamentos')
    expect(payments.getAllByText('Parcela do financiamento')).toHaveLength(2)
    expect(payments.getByText('10/03/2026')).toBeInTheDocument()
    expect(payments.getAllByText('R$ 2.500,00')).toHaveLength(2)
    expect(payments.getByText('R$ 5.000,00')).toBeInTheDocument()
  })

  it('explains how payments get linked when there are none', async () => {
    api.listPayments.mockResolvedValue([])
    renderPage()
    expect(await screen.findByText('Nenhum pagamento vinculado.')).toBeInTheDocument()
    expect(screen.getByText(/Itens de Saídas vinculados a esta dívida/)).toBeInTheDocument()
  })

  it('saves the balance of a month from "Atualizar saldo do mês"', async () => {
    renderPage()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Atualizar saldo do mês' }))[0]!)
    const sheet = within(screen.getByRole('dialog', { name: 'Atualizar saldo do mês' }))
    // Starts on the current month (jun/2026).
    expect(sheet.getByLabelText('Mês')).toHaveValue('2026-06-01')
    fireEvent.change(sheet.getByLabelText('Saldo devedor'), { target: { value: '7000000' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(api.createBalance).toHaveBeenCalledWith(debt, '2026-06-01', 70_000_00))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.getDebt).toHaveBeenCalledTimes(2)
  })

  it('refuses a month that already has a balance', async () => {
    renderPage()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Atualizar saldo do mês' }))[0]!)
    const sheet = within(screen.getByRole('dialog', { name: 'Atualizar saldo do mês' }))
    fireEvent.change(sheet.getByLabelText('Mês'), { target: { value: '2026-03-01' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    expect(sheet.getByText('Já existe um saldo neste mês. Edite o que existe.')).toBeInTheDocument()
    expect(api.createBalance).not.toHaveBeenCalled()
  })

  it('shows the same message when the database says the month is taken', async () => {
    api.createBalance.mockRejectedValue(new DebtBalanceExistsError('2026-06-01'))
    renderPage()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Atualizar saldo do mês' }))[0]!)
    const sheet = within(screen.getByRole('dialog', { name: 'Atualizar saldo do mês' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    expect(await sheet.findByRole('alert')).toHaveTextContent('Já existe um saldo neste mês')
  })

  it('edits a balance, keeping its month', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar saldo de fev/2026, R$ 90.000,00' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Editar saldo' }))
    expect(sheet.getByLabelText('Mês')).toBeDisabled()
    fireEvent.change(sheet.getByLabelText('Saldo devedor'), { target: { value: '8800000' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(api.updateBalance).toHaveBeenCalledWith('b-2026-02-01', 88_000_00))
  })

  it('deletes a balance after confirming', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar saldo de fev/2026, R$ 90.000,00' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Editar saldo' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Excluir' }))
    expect(api.deleteBalance).not.toHaveBeenCalled()
    fireEvent.click(sheet.getByRole('button', { name: 'Excluir' }))
    await waitFor(() => expect(api.deleteBalance).toHaveBeenCalledWith('b-2026-02-01'))
  })

  it('edits the debt', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar dívida' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Editar dívida' }))
    expect(sheet.getByLabelText('Nome')).toHaveValue('Financiamento')
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Apartamento' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(api.updateDebt).toHaveBeenCalledWith(
        'd1',
        expect.objectContaining({ name: 'Apartamento', originalCents: 100_000_00, installmentCents: 2_500_00, installmentCount: 40 }),
      ),
    )
  })

  it('does not offer to archive while something is still owed', async () => {
    renderPage()
    await screen.findByRole('region', { name: 'Saldo devedor' })
    expect(screen.queryByRole('button', { name: 'Arquivar dívida quitada' })).not.toBeInTheDocument()
  })

  it('archives a paid-off debt', async () => {
    api.listBalances.mockResolvedValue([balance('2026-02-01', 10_000_00), balance('2026-03-01', 0)])
    renderPage()
    expect(await screen.findByText('Dívida quitada.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Arquivar dívida quitada' }))
    await waitFor(() => expect(api.setDebtArchived).toHaveBeenCalledWith('d1', true))
  })

  it('an archived debt can be reactivated and takes no new balance', async () => {
    api.getDebt.mockResolvedValue({ ...debt, archived: true })
    api.listBalances.mockResolvedValue([balance('2026-03-01', 0)])
    renderPage()
    expect(await screen.findByText(/Dívida arquivada/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Atualizar saldo do mês' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reativar dívida' }))
    await waitFor(() => expect(api.setDebtArchived).toHaveBeenCalledWith('d1', false))
  })

  it('offers a retry when loading fails', async () => {
    api.getDebt.mockRejectedValueOnce(new Error('boom'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Financiamento' })).toBeInTheDocument()
  })
})

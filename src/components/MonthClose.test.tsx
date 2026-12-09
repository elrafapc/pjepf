import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MonthCloseState } from '../data/monthClose.ts'
import type { MonthItem } from '../domain/recurrence.ts'

const api = vi.hoisted(() => ({
  closeMonth: vi.fn(),
  closeMonthWithTransfer: vi.fn(),
  getMonthClose: vi.fn(),
  reopenMonth: vi.fn(),
}))
vi.mock('../data/monthClose.ts', () => api)

const { default: MonthClose } = await import('./MonthClose.tsx')

// Fake values only.
const MONTH = '2026-12-01'
const checking = { id: 'checking', type: 'checking' }
const box = (id: string, name: string, balanceCents: number, goalCents: number | null) => ({
  id,
  name,
  balanceCents,
  goalCents,
  account: { id, type: 'savings', name },
})

const STATE = {
  closed: false,
  checking,
  boxes: [box('b-full', 'Viagem', 100_000, 100_000), box('b-low', 'Reserva', 10_000, 100_000), box('b-ex', 'Excedente', 0, null)],
} as unknown as MonthCloseState

const RENT = {
  kind: 'fixed',
  amountCents: 250_000,
  status: 'pending',
  name: 'Aluguel',
} as unknown as MonthItem

function setup(overrides: Partial<React.ComponentProps<typeof MonthClose>> = {}) {
  const onChanged = vi.fn()
  const onShowItems = vi.fn()
  render(
    <MonthClose
      month={MONTH}
      householdId="household-1"
      items={[RENT]}
      // missing savings 1.000,00 − 200,00 = 800,00; leftover 300,00 → suggested 1.100,00
      figures={{ savingsPlannedCents: 100_000, savingsTransferredCents: 20_000, economicBalanceCents: 30_000 }}
      checkingBalanceCents={500_000}
      closed={false}
      onChanged={onChanged}
      onShowItems={onShowItems}
      {...overrides}
    />,
  )
  return { onChanged, onShowItems }
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getMonthClose.mockResolvedValue(STATE)
  api.closeMonth.mockResolvedValue(undefined)
  api.closeMonthWithTransfer.mockResolvedValue(undefined)
  api.reopenMonth.mockResolvedValue(undefined)
})

describe('MonthClose', () => {
  it('suggests missing savings + leftover and preselects the first box below its goal', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar mês' }))
    const input = await screen.findByLabelText('Valor a mover para a caixinha')
    expect(input).toHaveValue('R$ 1.100,00')
    await waitFor(() => expect(screen.getByLabelText('Caixinha')).toHaveValue('b-low'))
    expect(screen.getByText(/1 item/)).toBeInTheDocument()
  })

  it('transfers into the chosen box and closes', async () => {
    const { onChanged } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar mês' }))
    await screen.findByLabelText('Valor a mover para a caixinha')
    await waitFor(() => expect(screen.getByLabelText('Caixinha')).toHaveValue('b-low'))
    fireEvent.click(screen.getByRole('button', { name: 'Transferir e fechar' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(api.closeMonthWithTransfer).toHaveBeenCalledWith('household-1', MONTH, {
      checking,
      savings: expect.objectContaining({ id: 'b-low' }),
      amountCents: 110_000,
    })
  })

  it('closes without transferring', async () => {
    const { onChanged } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar mês' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Fechar sem transferir' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(api.closeMonth).toHaveBeenCalledWith('household-1', MONTH)
    expect(api.closeMonthWithTransfer).not.toHaveBeenCalled()
  })

  it('warns when the amount is larger than the checking balance', async () => {
    setup({ checkingBalanceCents: 50_000 })
    fireEvent.click(screen.getByRole('button', { name: 'Fechar mês' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Mais do que a conta corrente tem agora')
  })

  it('shows the error and stays open when the close fails', async () => {
    api.closeMonth.mockRejectedValue(new Error('boom'))
    const { onChanged } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar mês' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Fechar sem transferir' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível fechar o mês')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('reopens a closed month', async () => {
    const { onChanged } = setup({ closed: true })
    expect(screen.queryByRole('button', { name: 'Fechar mês' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reabrir mês' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(api.reopenMonth).toHaveBeenCalledWith('household-1', MONTH)
  })

  it('goes to the unpaid items', async () => {
    const { onShowItems } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar mês' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Ver os itens' }))
    expect(onShowItems).toHaveBeenCalled()
  })
})

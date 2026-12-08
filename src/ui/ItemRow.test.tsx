import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Badge } from './Badge.tsx'
import { ItemRow } from './ItemRow.tsx'

function renderRow(status: 'paid' | 'pending') {
  const onToggle = vi.fn()
  const onEditAmount = vi.fn()
  render(
    <ul>
      <ItemRow
        name="Aluguel"
        amount={150000}
        badge={<Badge>Recorrente</Badge>}
        meta="Fixa · dia 10"
        status={status}
        onToggle={onToggle}
        onEditAmount={onEditAmount}
      />
    </ul>,
  )
  return { onToggle, onEditAmount }
}

describe('ItemRow', () => {
  it('shows name, meta, badge and amount', () => {
    renderRow('pending')
    expect(screen.getByText('Aluguel')).toBeInTheDocument()
    expect(screen.getByText('Fixa · dia 10')).toBeInTheDocument()
    expect(screen.getByText('Recorrente')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Editar valor de Aluguel' })).toHaveTextContent('R$ 1.500,00')
  })

  it('pending: unchecked with a dot and a text marker', () => {
    renderRow('pending')
    expect(screen.getByRole('checkbox', { name: 'Pago: Aluguel' })).not.toBeChecked()
    expect(screen.getByText('Pendente')).toBeInTheDocument()
  })

  it('paid: checked with ✓ and no pending marker', () => {
    renderRow('paid')
    const toggle = screen.getByRole('checkbox', { name: 'Pago: Aluguel' })
    expect(toggle).toBeChecked()
    expect(toggle.querySelector('svg')).not.toBeNull()
    expect(screen.queryByText('Pendente')).not.toBeInTheDocument()
  })

  it('toggles and opens the amount editor', () => {
    const { onToggle, onEditAmount } = renderRow('pending')
    fireEvent.click(screen.getByRole('checkbox'))
    expect(onToggle).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Aluguel' }))
    expect(onEditAmount).toHaveBeenCalledOnce()
  })

  it('accepts a custom toggle label (e.g. income)', () => {
    render(
      <ul>
        <ItemRow name="Cliente" amount={100} status="pending" toggleLabel="Recebido: Cliente" onToggle={vi.fn()} onEditAmount={vi.fn()} />
      </ul>,
    )
    expect(screen.getByRole('checkbox', { name: 'Recebido: Cliente' })).toBeInTheDocument()
  })
})

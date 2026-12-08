import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { EditAmountSheet, type EditableItem } from './EditAmountSheet.tsx'

const recurring: EditableItem = { name: 'Aluguel', amount: 150000, recurring: true }

function setup(item: EditableItem | null = recurring) {
  const onSave = vi.fn()
  const onClose = vi.fn()
  render(<EditAmountSheet item={item} onSave={onSave} onClose={onClose} />)
  return { onSave, onClose }
}

describe('EditAmountSheet', () => {
  it('is closed without an item', () => {
    setup(null)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens with the item name and amount, "Só este mês" selected', () => {
    setup()
    expect(screen.getByRole('dialog', { name: 'Aluguel' })).toBeInTheDocument()
    expect(screen.getByLabelText('Valor')).toHaveValue('R$ 1.500,00')
    expect(screen.getByRole('button', { name: 'Só este mês' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('saves only this month by default', () => {
    const { onSave } = setup()
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: 'R$ 1.600,000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith('month', 1600000)
  })

  it('saves from this month on', () => {
    const { onSave } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'A partir deste mês' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith('from_month', 150000)
  })

  it('ends the item from this month on', () => {
    const { onSave } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar a partir deste mês' }))
    expect(onSave).toHaveBeenCalledWith('end_from_month', 150000)
  })

  it('one-off items have no scope choice and no end action', () => {
    const { onSave } = setup({ name: 'Conserto', amount: 5000, recurring: false })
    expect(screen.queryByRole('button', { name: 'A partir deste mês' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Encerrar a partir deste mês' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith('month', 5000)
  })

  it('Cancelar closes', () => {
    const { onClose } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('shows a save error', () => {
    render(
      <EditAmountSheet item={{ name: 'Aluguel', amount: 100, recurring: true }} onSave={vi.fn()} onClose={vi.fn()} error="Falhou." />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Falhou.')
  })
})

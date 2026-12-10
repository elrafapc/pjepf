import { fireEvent, render, screen, within } from '@testing-library/react'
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
    expect(onSave).toHaveBeenCalledWith('month', 1600000, 'Aluguel')
  })

  it('saves from this month on', () => {
    const { onSave } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'A partir deste mês' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith('from_month', 150000, 'Aluguel')
  })

  it('ends the item from this month on', () => {
    const { onSave } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar a partir deste mês' }))
    expect(onSave).toHaveBeenCalledWith('end_from_month', 150000, 'Aluguel')
  })

  it('one-off items have no scope choice and no end action', () => {
    const { onSave } = setup({ name: 'Conserto', amount: 5000, recurring: false })
    expect(screen.queryByRole('button', { name: 'A partir deste mês' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Encerrar a partir deste mês' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith('month', 5000, 'Conserto')
  })

  it('renames: the new name is saved with the amount, trimmed', () => {
    const { onSave } = setup()
    expect(screen.getByLabelText('Nome')).toHaveValue('Aluguel')
    expect(screen.getByText('O novo nome vale para todos os meses.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: '  Aluguel do apê ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith('month', 150000, 'Aluguel do apê')
  })

  it('requires a name', () => {
    const { onSave } = setup()
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: ' ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(screen.getByText('Informe o nome.')).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('deletes a one-off after confirmation', () => {
    const onDelete = vi.fn()
    render(
      <EditAmountSheet
        item={{ name: 'Conserto', amount: 5000, recurring: false }}
        onSave={vi.fn()}
        onClose={vi.fn()}
        onDelete={onDelete}
        deleteMessage="O pagamento também sai da conta corrente."
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }))
    expect(screen.getByText('O pagamento também sai da conta corrente.')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('group', { name: 'Confirmar exclusão' })).getByRole('button', { name: 'Excluir' }))
    expect(onDelete).toHaveBeenCalledOnce()
  })

  it('a recurring item cannot be deleted, only ended', () => {
    render(<EditAmountSheet item={recurring} onSave={vi.fn()} onClose={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Encerrar a partir deste mês' })).toBeInTheDocument()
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

  describe('percent items (ADR-026)', () => {
    const percentItem: EditableItem = { name: 'Item em %', amount: 80000, recurring: true, percent: 1000, caption: '10% da renda pessoal' }

    it('shows the computed value and the percent instead of an amount', () => {
      setup(percentItem)
      expect(screen.queryByLabelText('Valor')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Só este mês' })).not.toBeInTheDocument()
      expect(screen.getByText('R$ 800,00')).toBeInTheDocument()
      expect(screen.getByText(/10% da renda pessoal/)).toBeInTheDocument()
      expect(screen.getByLabelText('Alterar % a partir deste mês')).toHaveValue('10')
    })

    it('changes the percent from this month on', () => {
      const { onSave } = setup(percentItem)
      fireEvent.change(screen.getByLabelText('Alterar % a partir deste mês'), { target: { value: '12,5' } })
      fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
      expect(onSave).toHaveBeenCalledWith('percent_from_month', 1250, 'Item em %')
    })

    it('rejects an invalid percent', () => {
      const { onSave } = setup(percentItem)
      fireEvent.change(screen.getByLabelText('Alterar % a partir deste mês'), { target: { value: '0' } })
      fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
      expect(screen.getByText('Informe um percentual entre 0,01 e 100.')).toBeInTheDocument()
      expect(onSave).not.toHaveBeenCalled()
    })

    it('skips this month, or brings a skipped month back', () => {
      const { onSave } = setup(percentItem)
      fireEvent.click(screen.getByRole('button', { name: 'Pular este mês' }))
      expect(onSave).toHaveBeenCalledWith('skip_month', 80000, 'Item em %')
    })

    it('a skipped month offers "Voltar a calcular este mês"', () => {
      const { onSave } = setup({ ...percentItem, amount: 0, skipped: true })
      expect(screen.getByText(/Pulado este mês/)).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Voltar a calcular este mês' }))
      expect(onSave).toHaveBeenCalledWith('unskip_month', 0, 'Item em %')
    })

    it('can still end the item from this month on', () => {
      const { onSave } = setup(percentItem)
      fireEvent.click(screen.getByRole('button', { name: 'Encerrar a partir deste mês' }))
      expect(onSave).toHaveBeenCalledWith('end_from_month', 80000, 'Item em %')
    })
  })
})

import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HideValuesProvider, HideValuesToggle } from '../ui/HideValues.tsx'
import { CardPicker, StatementPreview } from './PurchaseParts.tsx'

// Fake values only. Closes on the 3rd, due on the 10th.
const CARD = {
  id: 'card-1',
  householdId: 'household-1',
  type: 'card' as const,
  name: 'Cartão A',
  bank: null,
  openingBalanceCents: 0,
  openingDate: '2026-12-01',
  goalCents: null,
  closingDay: 3,
  dueDay: 10,
  archived: false,
  color: 'purple' as const,
}

describe('StatementPreview', () => {
  it('says the statement and its due date; one-time has no installment line', () => {
    render(<StatementPreview card={CARD} date="2027-03-02" totalCents={5000} installments={1} />)
    expect(screen.getByText('Entra na fatura de mar/2027 (vence 10/03)')).toBeInTheDocument()
    expect(screen.queryByText(/última em/)).not.toBeInTheDocument()
  })

  it('with installments: the value of each and the last statement', () => {
    render(<StatementPreview card={CARD} date="2027-03-03" totalCents={60000} installments={6} />)
    expect(screen.getByText('Entra na fatura de abr/2027 (vence 10/04)')).toBeInTheDocument()
    expect(screen.getByText('6× de R$ 100,00 · última em set/2027')).toBeInTheDocument()
  })

  it('names the first installment when it carries the leftover cents', () => {
    render(<StatementPreview card={CARD} date="2027-03-02" totalCents={10000} installments={3} />)
    expect(screen.getByText('3× de R$ 33,33 · última em mai/2027 (1ª de R$ 33,34)')).toBeInTheDocument()
  })

  it('shows nothing for a date being typed', () => {
    const { container } = render(<StatementPreview card={CARD} date="" totalCents={10000} installments={1} />)
    expect(container).toHaveTextContent('')
  })

  it('masks amounts when values are hidden', () => {
    localStorage.clear()
    render(
      <HideValuesProvider>
        <HideValuesToggle />
        <StatementPreview card={CARD} date="2027-03-03" totalCents={60000} installments={6} />
      </HideValuesProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar valores' }))
    expect(screen.getByText('6× de R$ ••••• · última em set/2027')).toBeInTheDocument()
    localStorage.clear()
  })
})

describe('CardPicker', () => {
  it('shows each card with its color swatch and picks one', () => {
    const onChange = vi.fn()
    render(<CardPicker cards={[CARD]} value={null} onChange={onChange} />)
    const chip = screen.getByRole('button', { name: 'Cartão A' })
    expect(chip.querySelector('[data-accent="purple"]')).not.toBeNull()
    fireEvent.click(chip)
    expect(onChange).toHaveBeenCalledWith('card-1')
  })
})

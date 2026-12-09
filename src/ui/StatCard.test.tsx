import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { StatCard } from './StatCard.tsx'

describe('StatCard', () => {
  it('shows the label above the formatted amount and a toned hint', () => {
    render(<StatCard label="Renda pessoal" amount={800000} hint="R$ 100,00 a receber" hintTone="estimated" />)
    const region = screen.getByRole('region', { name: 'Renda pessoal' })
    expect(region).toHaveTextContent('R$ 8.000,00')
    expect(screen.getByText('R$ 100,00 a receber')).toHaveClass('tone-estimated')
  })

  it('marks a negative amount with a minus sign and the negative style', () => {
    render(<StatCard label="Saldo econômico" amount={-8500} />)
    expect(screen.getByText('−R$ 85,00').closest('p')).toHaveClass('stat__amount--negative')
  })
})

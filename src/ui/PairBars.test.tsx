import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { HideValuesProvider } from './HideValues.tsx'
import { PairBars } from './PairBars.tsx'

const bars = [
  { label: 'jan', first: 1_000_000, second: 400_000 },
  { label: 'fev', first: 1_000_000, second: 1_200_000, forecast: true },
  { label: 'mar', first: 0, second: 0, empty: true },
]

function chart() {
  return (
    <PairBars
      bars={bars}
      firstName="Renda"
      secondName="Gastos"
      firstColor="var(--chart-1)"
      secondColor="var(--chart-4)"
      label="Renda e gastos por mês"
      forecastLabel="previsto"
    />
  )
}

describe('PairBars', () => {
  it('writes every value in its text alternative, with forecast and empty months named', () => {
    render(chart())
    const image = screen.getByRole('img')
    const label = image.getAttribute('aria-label')!
    expect(label).toContain('jan Renda R$ 10.000,00, Gastos R$ 4.000,00')
    expect(label).toContain('fev (previsto) Renda R$ 10.000,00, Gastos R$ 12.000,00')
    expect(label).toContain('mar sem dados')
  })

  it('never relies on color alone: the legend names both series and the second is hatched', () => {
    const { container } = render(chart())
    expect(screen.getByText('Renda')).toBeInTheDocument()
    expect(screen.getByText('Gastos')).toBeInTheDocument()
    expect(container.querySelector('.pair-bars__swatch--hatched')).not.toBeNull()
    expect(container.querySelector('pattern')).not.toBeNull()
  })

  it('draws two bars per month with data and labels forecast and empty months', () => {
    const { container } = render(chart())
    expect(container.querySelectorAll('svg rect').length).toBe(1 + 2 * 2 + 1) // the pattern's background + 2 months + the empty month's thin placeholder
    expect(screen.getByText('previsto')).toBeInTheDocument()
    expect(container.querySelector('.pair-bars__labels')).toHaveTextContent('mar—')
  })

  it('draws the forecast month dashed', () => {
    const { container } = render(chart())
    expect(container.querySelectorAll('g[opacity="0.6"] rect[stroke-dasharray]')).toHaveLength(2)
  })

  it('masks amounts while values are hidden', () => {
    localStorage.setItem('financas:hide-values', '1')
    render(<HideValuesProvider>{chart()}</HideValuesProvider>)
    const label = screen.getByRole('img').getAttribute('aria-label')!
    expect(label).toContain('R$ •••••')
    expect(label).not.toMatch(/\d{2}\.\d{3}/)
    localStorage.clear()
  })
})

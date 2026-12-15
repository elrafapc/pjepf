import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { HideValuesProvider } from './HideValues.tsx'
import { SplitBar } from './SplitBar.tsx'

const parts = [
  { key: 'a', name: 'Essencial', cents: 60_000, color: 'var(--chart-2)' },
  { key: 'b', name: 'Supérfluo', cents: 30_000, color: 'var(--chart-4)', hatched: true },
  { key: 'c', name: 'Sem classificação', cents: 0, color: 'var(--chart-6)' },
]

describe('SplitBar', () => {
  it('writes every part, with its amount, in the text alternative', () => {
    render(<SplitBar parts={parts} label="Gastos por necessidade" />)
    expect(screen.getByRole('img', { name: 'Gastos por necessidade: Essencial R$ 600,00, Supérfluo R$ 300,00, Sem classificação R$ 0,00' })).toBeInTheDocument()
  })

  it('draws a part per amount, hatched where asked, none for zero', () => {
    const { container } = render(<SplitBar parts={parts} label="x" />)
    const rects = [...container.querySelectorAll('svg > rect')]
    // the track + two parts
    expect(rects).toHaveLength(3)
    expect(rects[1]?.getAttribute('width')).toBe(`${(60_000 / 90_000) * 100}%`)
    expect(rects[2]?.getAttribute('fill')).toMatch(/^url\(#/)
    expect(container.querySelectorAll('pattern')).toHaveLength(1)
  })

  it('draws only the track without spending', () => {
    const { container } = render(<SplitBar parts={parts.map((p) => ({ ...p, cents: 0 }))} label="x" />)
    expect(container.querySelectorAll('svg > rect')).toHaveLength(1)
  })

  it('masks the amounts while values are hidden', () => {
    localStorage.setItem('financas:hide-values', '1')
    render(
      <HideValuesProvider>
        <SplitBar parts={parts} label="x" />
      </HideValuesProvider>,
    )
    expect(screen.getByRole('img').getAttribute('aria-label')).not.toMatch(/[1-9]/)
    localStorage.clear()
  })
})

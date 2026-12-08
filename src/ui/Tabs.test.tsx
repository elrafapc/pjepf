import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { Tabs } from './Tabs.tsx'

const TABS = [
  { value: 'a', label: 'Entradas' },
  { value: 'b', label: 'Saídas' },
  { value: 'c', label: 'Plano' },
] as const

function Harness() {
  const [value, setValue] = useState<'a' | 'b' | 'c'>('a')
  return (
    <Tabs label="Seções" tabs={TABS} value={value} onChange={setValue}>
      painel {value}
    </Tabs>
  )
}

describe('Tabs', () => {
  it('shows the selected tab panel and switches on click', () => {
    render(<Harness />)
    expect(screen.getByRole('tab', { name: 'Entradas' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Entradas' })).toHaveTextContent('painel a')
    fireEvent.click(screen.getByRole('tab', { name: 'Saídas' }))
    expect(screen.getByRole('tabpanel', { name: 'Saídas' })).toHaveTextContent('painel b')
  })

  it('moves with the arrow keys, wrapping around', () => {
    render(<Harness />)
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Entradas' }), { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { name: 'Plano' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Plano' })).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Plano' }), { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Entradas' })).toHaveAttribute('aria-selected', 'true')
  })
})

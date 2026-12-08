import { fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Month } from '../domain/month.ts'
import { MonthPicker } from './MonthPicker.tsx'

function Harness({ initial }: { initial: Month }) {
  const [month, setMonth] = useState(initial)
  return (
    <>
      <MonthPicker month={month} onChange={setMonth} />
      <output data-testid="month">{month}</output>
    </>
  )
}

const shown = () => screen.getByTestId('month').textContent

function openSheet() {
  fireEvent.click(screen.getByRole('button', { name: /Escolher mês/ }))
  return screen.getByRole('dialog', { name: 'Escolher mês' })
}

describe('MonthPicker', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 8))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows the month label', () => {
    render(<Harness initial="2026-12-01" />)
    expect(screen.getByRole('button', { name: 'Escolher mês, atual dez/2026' })).toHaveTextContent('dez/2026')
  })

  it('arrows cross year boundaries', () => {
    render(<Harness initial="2026-12-01" />)
    fireEvent.click(screen.getByRole('button', { name: 'Próximo mês' }))
    expect(shown()).toBe('2027-01-01')
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    expect(shown()).toBe('2026-11-01')
  })

  it('goes back from January to December of the previous year', () => {
    render(<Harness initial="2027-01-01" />)
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    expect(shown()).toBe('2026-12-01')
  })

  it('the sheet picks a year and month', () => {
    render(<Harness initial="2026-12-01" />)
    const sheet = openSheet()
    expect(within(sheet).getByText('2026')).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'dez/2026' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Ano anterior' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Ano anterior' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Próximo ano' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'mar/2025' }))
    expect(shown()).toBe('2025-03-01')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows a 4×3 grid of months', () => {
    render(<Harness initial="2026-12-01" />)
    const sheet = openSheet()
    const labels = within(sheet)
      .getAllByRole('button', { name: /\/2026$/ })
      .map((b) => b.textContent)
    expect(labels).toEqual(['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'])
  })

  it('"Ir para o mês atual" jumps to the current month', () => {
    render(<Harness initial="2024-05-01" />)
    const sheet = openSheet()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Ir para o mês atual' }))
    expect(shown()).toBe('2026-12-01')
  })

  it('reopening the sheet starts at the selected year', () => {
    render(<Harness initial="2026-12-01" />)
    let sheet = openSheet()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Próximo ano' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    sheet = openSheet()
    expect(within(sheet).getByText('2026')).toBeInTheDocument()
  })
})

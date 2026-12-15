import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { YearPicker } from './YearPicker.tsx'

describe('YearPicker', () => {
  it('moves one year at a time', () => {
    const onChange = vi.fn()
    render(<YearPicker year={2026} first={2024} last={2027} onChange={onChange} />)
    expect(screen.getByText('2026')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ano anterior' }))
    fireEvent.click(screen.getByRole('button', { name: 'Próximo ano' }))
    expect(onChange.mock.calls).toEqual([[2025], [2027]])
  })

  it('disables the arrows at the first and the last year', () => {
    const onChange = vi.fn()
    const { rerender } = render(<YearPicker year={2024} first={2024} last={2027} onChange={onChange} />)
    const previous = screen.getByRole('button', { name: 'Ano anterior' })
    expect(previous).toBeDisabled()
    fireEvent.click(previous)
    expect(onChange).not.toHaveBeenCalled()
    rerender(<YearPicker year={2027} first={2024} last={2027} onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'Próximo ano' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Ano anterior' })).toBeEnabled()
  })
})

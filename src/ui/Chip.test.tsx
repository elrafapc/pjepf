import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Chip } from './Chip.tsx'

describe('Chip', () => {
  it('exposes selection with aria-pressed and calls onClick', () => {
    const onClick = vi.fn()
    const { rerender } = render(<Chip selected={false} onClick={onClick}>Farmácia</Chip>)
    const chip = screen.getByRole('button', { name: 'Farmácia' })
    expect(chip).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(chip)
    expect(onClick).toHaveBeenCalledOnce()
    rerender(<Chip selected onClick={onClick}>Farmácia</Chip>)
    expect(chip).toHaveAttribute('aria-pressed', 'true')
  })
})

import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FabGasto } from './FabGasto.tsx'

describe('FabGasto', () => {
  it('renders "+ Gasto" and calls onClick', () => {
    const onClick = vi.fn()
    render(<FabGasto onClick={onClick} />)
    fireEvent.click(screen.getByRole('button', { name: 'Gasto' }))
    expect(onClick).toHaveBeenCalledOnce()
  })
})

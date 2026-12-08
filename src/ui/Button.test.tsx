import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Button } from './Button.tsx'

describe('Button', () => {
  it('renders primary by default and handles clicks', () => {
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Salvar</Button>)
    const button = screen.getByRole('button', { name: 'Salvar' })
    expect(button).toHaveClass('btn', 'btn--primary')
    expect(button).toHaveAttribute('type', 'button')
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledOnce()
  })

  it.each(['secondary', 'ghost'] as const)('supports the %s variant', (variant) => {
    render(<Button variant={variant}>Ok</Button>)
    expect(screen.getByRole('button')).toHaveClass(`btn--${variant}`)
  })

  it('does not fire when disabled', () => {
    const onClick = vi.fn()
    render(<Button disabled onClick={onClick}>Salvar</Button>)
    fireEvent.click(screen.getByRole('button'))
    expect(onClick).not.toHaveBeenCalled()
  })
})

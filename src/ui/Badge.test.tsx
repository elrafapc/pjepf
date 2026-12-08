import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Badge } from './Badge.tsx'

describe('Badge', () => {
  it('defaults to neutral', () => {
    render(<Badge>Recorrente</Badge>)
    expect(screen.getByText('Recorrente')).toHaveClass('badge--neutral')
  })

  it.each(['estimated', 'alert', 'ok'] as const)('renders the %s tone', (tone) => {
    render(<Badge tone={tone}>x</Badge>)
    expect(screen.getByText('x')).toHaveClass(`badge--${tone}`)
  })
})

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Card } from './Card.tsx'

describe('Card', () => {
  it('renders title, aside and content as a labelled region', () => {
    render(
      <Card title="Fixas" aside="R$ 10,00">
        <p>conteúdo</p>
      </Card>,
    )
    expect(screen.getByRole('region', { name: 'Fixas' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Fixas' })).toBeInTheDocument()
    expect(screen.getByText('R$ 10,00')).toBeInTheDocument()
    expect(screen.getByText('conteúdo')).toBeInTheDocument()
  })

  it('renders without a header', () => {
    const { container } = render(<Card>só conteúdo</Card>)
    expect(container.querySelector('header')).toBeNull()
    expect(screen.getByText('só conteúdo')).toBeInTheDocument()
  })
})

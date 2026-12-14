import { render, screen } from '@testing-library/react'
import { Button } from './Button.tsx'
import { ButtonGroup } from './ButtonGroup.tsx'

describe('ButtonGroup', () => {
  it('holds its buttons in one group and keeps extra classes', () => {
    render(
      <ButtonGroup fill className="extra" role="group" aria-label="Ações">
        <Button>Um</Button>
        <Button variant="secondary">Dois</Button>
      </ButtonGroup>,
    )
    const group = screen.getByRole('group', { name: 'Ações' })
    expect(group).toHaveClass('button-group', 'button-group--fill', 'extra')
    expect(group.children).toHaveLength(2)
  })
})

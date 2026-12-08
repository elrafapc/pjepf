import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Field } from './Field.tsx'

describe('Field', () => {
  it('labels the control and describes it with the help text', () => {
    render(<Field label="Nome" help="Como aparece na lista.">{(control) => <input {...control} className="input" />}</Field>)
    const input = screen.getByLabelText('Nome')
    expect(input).toHaveAccessibleDescription('Como aparece na lista.')
    expect(input).not.toHaveAttribute('aria-invalid')
  })

  it('marks the control invalid and announces the error', () => {
    render(<Field label="Nome" error="Informe o nome.">{(control) => <input {...control} />}</Field>)
    const input = screen.getByLabelText('Nome')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription('Informe o nome.')
    expect(screen.getByRole('alert')).toHaveTextContent('Informe o nome.')
  })
})

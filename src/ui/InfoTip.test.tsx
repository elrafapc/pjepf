import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { InfoTip } from './InfoTip.tsx'

describe('InfoTip', () => {
  it('opens the help text from a labelled icon button and closes it', () => {
    render(<InfoTip title="Saldo final" text="Receitas − custos do CNPJ." />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ajuda: Saldo final' }))
    const dialog = screen.getByRole('dialog', { name: 'Saldo final' })
    expect(dialog).toHaveTextContent('Receitas − custos do CNPJ.')
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes on Esc', () => {
    render(<InfoTip title="Ajuda" text="Texto" />)
    fireEvent.click(screen.getByRole('button', { name: 'Ajuda: Ajuda' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

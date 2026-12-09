import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDelete } from './ConfirmDelete.tsx'

describe('ConfirmDelete', () => {
  it('asks for confirmation before deleting', () => {
    const onConfirm = vi.fn()
    render(<ConfirmDelete message="Some daqui." onConfirm={onConfirm} />)
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }))
    expect(onConfirm).not.toHaveBeenCalled()

    const group = within(screen.getByRole('group', { name: 'Confirmar exclusão' }))
    expect(group.getByText('Some daqui.')).toBeInTheDocument()
    fireEvent.click(group.getByRole('button', { name: 'Excluir' }))
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('"Voltar" cancels the confirmation', () => {
    const onConfirm = vi.fn()
    render(<ConfirmDelete message="Some daqui." onConfirm={onConfirm} />)
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }))
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(screen.queryByText('Some daqui.')).not.toBeInTheDocument()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('is disabled while busy', () => {
    render(<ConfirmDelete message="Some daqui." onConfirm={vi.fn()} busy />)
    expect(screen.getByRole('button', { name: 'Excluir' })).toBeDisabled()
  })
})

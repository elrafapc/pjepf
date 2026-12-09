import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { AppShell } from './AppShell.tsx'
import { BottomSheet } from './BottomSheet.tsx'
import { Money } from './Money.tsx'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell
        expenseSheet={({ open, onClose }) => (
          <BottomSheet open={open} title="Novo gasto" onClose={onClose}>
            <p>Formulário</p>
          </BottomSheet>
        )}
      >
        <h1>Conteúdo</h1>
      </AppShell>
    </MemoryRouter>,
  )
}

describe('AppShell', () => {
  it('wraps content in main with the bottom nav and the "+ Gasto" button', () => {
    renderAt('/')
    expect(screen.getByRole('main')).toHaveTextContent('Conteúdo')
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gasto' })).toBeInTheDocument()
  })

  it('marks the tab of the current route as active', () => {
    renderAt('/mes/2026-03')
    expect(screen.getByRole('link', { name: 'Mês' })).toHaveAttribute('aria-current', 'page')
  })

  it('"+ Gasto" opens the new expense sheet', () => {
    renderAt('/contas')
    fireEvent.click(screen.getByRole('button', { name: 'Gasto' }))
    expect(screen.getByRole('dialog', { name: 'Novo gasto' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('has an eye toggle in the header that masks every amount below it', () => {
    localStorage.clear()
    render(
      <MemoryRouter>
        <AppShell expenseSheet={() => null}>
          <Money cents={4590} />
        </AppShell>
      </MemoryRouter>,
    )
    expect(screen.getByText('R$ 45,90')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar valores' }))
    expect(screen.queryByText('R$ 45,90')).not.toBeInTheDocument()
    expect(screen.getByText('R$ •••••')).toBeInTheDocument()
    localStorage.clear()
  })
})

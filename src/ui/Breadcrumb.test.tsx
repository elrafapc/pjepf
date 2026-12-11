import { fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { AppShell } from './AppShell.tsx'
import { BottomSheet } from './BottomSheet.tsx'
import { useCrumbName } from './breadcrumbContext.ts'

function Screen() {
  const { pathname, search } = useLocation()
  const [open, setOpen] = useState(false)
  useCrumbName(pathname.startsWith('/contas/cartoes/') ? 'Cartão Exemplo' : undefined)
  return (
    <>
      <p data-testid="where">{`${pathname}${search}`}</p>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <BottomSheet open={open} title="Ajustar este mês" crumb="Ajustar" onClose={() => setOpen(false)}>
        <input aria-label="Valor" />
      </BottomSheet>
    </>
  )
}

function renderAt(path: string, state?: unknown) {
  render(
    <MemoryRouter initialEntries={[{ pathname: path.split('?')[0], search: path.split('?')[1] ?? '', state }]}>
      <AppShell expenseSheet={() => null}>
        <Screen />
      </AppShell>
    </MemoryRouter>,
  )
}

const path = () => within(screen.getByRole('navigation', { name: 'Você está em' }))
const trail = () => path().getAllByRole('listitem').map((item) => item.textContent)

describe('breadcrumb', () => {
  it.each([
    ['/', ['Início']],
    ['/mes/2026-12?aba=plano', ['Início', 'Mês', 'Plano']],
    ['/contas', ['Início', 'Contas']],
    ['/contas/cartoes/c1', ['Início', 'Contas', 'Cartão Exemplo']],
    ['/mais/perfil', ['Início', 'Mais', 'Perfil de renda']],
  ])('tops %s', (at, expected) => {
    renderAt(at)
    expect(trail()).toEqual(expected)
  })

  it('goes to any part', () => {
    renderAt('/mes/2026-12?aba=plano')
    fireEvent.click(path().getByRole('link', { name: 'Mês' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/mes/2026-12?aba=entradas')
  })

  it('tops a sheet with the screen and the sheet, without taking its focus', () => {
    renderAt('/mes/2026-12?aba=plano')
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Início', 'Mês', 'Plano', 'Ajustar'])
    expect(dialog.getByRole('textbox', { name: 'Valor' })).toHaveFocus()
  })

  it('a part of a sheet closes it and goes there', () => {
    renderAt('/mes/2026-12?aba=plano')
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Início' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
  })

  it('offers the way back when a hint or a first step brought the user', () => {
    renderAt('/contas', { origin: { to: '/mes/2026-12?aba=cartoes', label: 'Mês' } })
    fireEvent.click(path().getByRole('link', { name: 'Voltar para Mês' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/mes/2026-12?aba=cartoes')
    expect(screen.queryByRole('link', { name: /Voltar para/ })).not.toBeInTheDocument()
  })

  it('has no way back otherwise', () => {
    renderAt('/contas')
    expect(screen.queryByRole('link', { name: /Voltar para/ })).not.toBeInTheDocument()
  })
})

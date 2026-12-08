import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { BottomNav } from './BottomNav.tsx'
import { tabForPath } from './nav.tsx'

function Where() {
  return <p data-testid="path">{useLocation().pathname}</p>
}

describe('BottomNav', () => {
  it('shows the 5 tabs and marks the active one', () => {
    render(
      <MemoryRouter>
        <BottomNav active="contas" />
      </MemoryRouter>,
    )
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    const links = Array.from(nav.querySelectorAll('a')).map((a) => [a.textContent, a.getAttribute('href')])
    expect(links).toEqual([
      ['Início', '/'],
      ['Mês', '/mes'],
      ['Contas', '/contas'],
      ['Relatórios', '/relatorios'],
      ['Mais', '/mais'],
    ])
    expect(screen.getByRole('link', { name: 'Contas' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Início' })).not.toHaveAttribute('aria-current')
  })

  it('navigates when a tab is tapped', () => {
    render(
      <MemoryRouter>
        <BottomNav active="inicio" />
        <Routes>
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('link', { name: 'Relatórios' }))
    expect(screen.getByTestId('path')).toHaveTextContent('/relatorios')
  })
})

describe('tabForPath', () => {
  it.each([
    ['/', 'inicio'],
    ['/mes', 'mes'],
    ['/mes/2026-03', 'mes'],
    ['/contas', 'contas'],
    ['/relatorios', 'relatorios'],
    ['/mais', 'mais'],
    ['/mesa', undefined],
    ['/login', undefined],
  ])('%s → %s', (path, tab) => {
    expect(tabForPath(path)).toBe(tab)
  })
})

import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const signOut = vi.fn()
vi.mock('../data/auth.ts', () => ({ signOut: () => signOut() }))

const { default: Reports } = await import('./Reports.tsx')
const { default: More } = await import('./More.tsx')

describe('placeholder pages', () => {
  it.each([
    [Reports, 'Relatórios'],
    [More, 'Mais'],
  ])('renders the %# title', (Page, title) => {
    render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  })

  it('Mais links to Categorias', () => {
    render(
      <MemoryRouter>
        <More />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Categorias' })).toHaveAttribute('href', '/mais/categorias')
  })

  it.each([
    ['phone', false],
    ['computer', true],
  ])('Mais shows Ajuda only on a phone (%s)', (_, desktop) => {
    vi.stubGlobal('matchMedia', () => ({ matches: desktop, addEventListener: () => {}, removeEventListener: () => {} }))
    render(
      <MemoryRouter>
        <More />
      </MemoryRouter>,
    )
    const link = screen.queryByRole('link', { name: 'Ajuda' })
    if (desktop) expect(link).not.toBeInTheDocument()
    else expect(link).toHaveAttribute('href', '/ajuda')
    vi.unstubAllGlobals()
  })

  it('Mais has the Sair button', () => {
    render(
      <MemoryRouter>
        <More />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))
    expect(signOut).toHaveBeenCalledOnce()
  })
})

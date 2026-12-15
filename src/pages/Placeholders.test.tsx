import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const signOut = vi.fn()
vi.mock('../data/auth.ts', () => ({ signOut: () => signOut() }))
const isAdmin = vi.fn()
vi.mock('../data/admin.ts', () => ({ isAdmin: () => isAdmin() }))

const { default: Reports } = await import('./Reports.tsx')
const { default: More } = await import('./More.tsx')

beforeEach(() => {
  isAdmin.mockReset()
  isAdmin.mockResolvedValue(false)
})

describe('placeholder pages', () => {
  it.each([
    [true, true],
    [false, false],
  ])('Mais shows Admin only to admins (admin: %s)', async (admin, shown) => {
    isAdmin.mockResolvedValue(admin)
    render(
      <MemoryRouter>
        <More />
      </MemoryRouter>,
    )
    if (shown) expect(await screen.findByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin')
    else {
      await waitFor(() => expect(isAdmin).toHaveBeenCalled())
      expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument()
    }
  })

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

  it('Mais links to Membros (ADR-057)', () => {
    render(
      <MemoryRouter>
        <More />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Membros' })).toHaveAttribute('href', '/mais/membros')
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

  it('Mais has "Enviar sugestão", which opens the sheet (ADR-055)', () => {
    render(
      <MemoryRouter>
        <More />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Enviar sugestão' }))
    expect(screen.getByRole('dialog', { name: 'Enviar sugestão' })).toBeInTheDocument()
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

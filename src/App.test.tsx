import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthUser } from './data/auth.ts'

let emit: (user: AuthUser | null) => void = () => {}
const signOut = vi.fn()

vi.mock('./data/auth.ts', () => ({
  onAuthChange: (cb: (user: AuthUser | null) => void) => {
    emit = cb
    return () => {}
  },
  signIn: vi.fn(),
  signOut: () => signOut(),
}))

const { default: App } = await import('./App.tsx')

const user: AuthUser = { id: 'u1', email: 'a@example.com' }

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  signOut.mockReset()
})

describe('App', () => {
  it('shows loading until the session is resolved', () => {
    renderAt('/')
    expect(screen.getByText('Carregando…')).toBeInTheDocument()
  })

  it('redirects a signed-out visitor from a protected route to Login', () => {
    renderAt('/')
    act(() => emit(null))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sair' })).not.toBeInTheDocument()
  })

  it('shows the home screen inside the app shell when a session exists (e.g. after reload)', () => {
    renderAt('/')
    act(() => emit(user))
    expect(screen.getByRole('heading', { level: 1, name: 'Início' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gasto' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Início' })).toHaveAttribute('aria-current', 'page')
  })

  it('links the bottom nav to the Month page', () => {
    renderAt('/')
    act(() => emit(user))
    expect(screen.getByRole('link', { name: 'Mês' })).toHaveAttribute('href', '/mes')
  })

  it.each([
    ['/contas', 'Contas'],
    ['/relatorios', 'Relatórios'],
    ['/mais', 'Mais'],
  ])('renders %s inside the app shell with its tab active', (path, title) => {
    renderAt(path)
    act(() => emit(user))
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: title })).toHaveAttribute('aria-current', 'page')
  })

  it.each(['/contas', '/relatorios', '/mais'])('protects %s', (path) => {
    renderAt(path)
    act(() => emit(null))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument()
  })

  it('protects the Month page', () => {
    renderAt('/mes/2026-03')
    act(() => emit(null))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
  })

  it('sends a signed-in user away from /login', () => {
    renderAt('/login')
    act(() => emit(user))
    expect(screen.getByRole('heading', { level: 1, name: 'Início' })).toBeInTheDocument()
  })

  it('signs out from Mais and returns to Login', () => {
    renderAt('/mais')
    act(() => emit(user))
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))
    expect(signOut).toHaveBeenCalled()
    act(() => emit(null))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
  })
})

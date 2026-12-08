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

  it('shows the app with a Sign out button when a session exists (e.g. after reload)', () => {
    renderAt('/')
    act(() => emit(user))
    expect(screen.getByRole('heading', { name: 'Finanças' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument()
  })

  it('sends a signed-in user away from /login', () => {
    renderAt('/login')
    act(() => emit(user))
    expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument()
  })

  it('returns to Login after signing out', () => {
    renderAt('/')
    act(() => emit(user))
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))
    expect(signOut).toHaveBeenCalled()
    act(() => emit(null))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
  })
})

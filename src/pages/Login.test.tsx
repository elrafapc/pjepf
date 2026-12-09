import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const signIn = vi.fn()
vi.mock('../data/auth.ts', () => ({ signIn: (...args: unknown[]) => signIn(...args) }))

const { default: Login } = await import('./Login.tsx')

function fillAndSubmit(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
}

beforeEach(() => {
  signIn.mockReset()
})

describe('Login', () => {
  it('shows why the session ended when given a notice', () => {
    render(<Login notice="Sua sessão foi encerrada por inatividade." />)
    expect(screen.getByRole('status')).toHaveTextContent('Sua sessão foi encerrada por inatividade.')
  })

  it('signs in with email and password', async () => {
    signIn.mockResolvedValue(null)
    render(<Login />)
    fillAndSubmit('a@example.com', 'secret')
    await waitFor(() => expect(signIn).toHaveBeenCalledWith('a@example.com', 'secret'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows an error for wrong credentials', async () => {
    signIn.mockResolvedValue('invalid_credentials')
    render(<Login />)
    fillAndSubmit('a@example.com', 'wrong')
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos.')
  })

  it('shows a generic error when sign-in throws', async () => {
    signIn.mockRejectedValue(new Error('network'))
    render(<Login />)
    fillAndSubmit('a@example.com', 'secret')
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível entrar.')
  })

  it('has no sign-up link', () => {
    render(<Login />)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.queryByText(/cadastr|criar conta/i)).not.toBeInTheDocument()
  })
})

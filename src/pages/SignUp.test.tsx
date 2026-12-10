import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const signUp = vi.fn()
vi.mock('../data/auth.ts', () => ({ signUp: (...args: unknown[]) => signUp(...args) }))

const { default: SignUp } = await import('./SignUp.tsx')

const show = () => render(<SignUp />, { wrapper: MemoryRouter })

function fill({ email = 'a@example.com', password = 'longsecret', confirm = undefined as string | undefined, code = 'ABCD1234' } = {}) {
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: password } })
  fireEvent.change(screen.getByLabelText('Confirmar senha'), { target: { value: confirm ?? password } })
  fireEvent.change(screen.getByLabelText('Código de convite'), { target: { value: code } })
  fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
}

beforeEach(() => {
  signUp.mockReset()
})

describe('SignUp', () => {
  it('signs up with the invite code and asks to confirm the email', async () => {
    signUp.mockResolvedValue(null)
    show()
    fill()
    await waitFor(() => expect(signUp).toHaveBeenCalledWith('a@example.com', 'longsecret', 'ABCD1234'))
    expect(await screen.findByRole('heading', { name: 'Confira seu e-mail para confirmar a conta' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('a@example.com')
    expect(screen.getByRole('link', { name: 'Ir para o login' })).toHaveAttribute('href', '/login')
  })

  it('refuses different passwords without calling Supabase', () => {
    show()
    fill({ confirm: 'otherpassword' })
    expect(screen.getByRole('alert')).toHaveTextContent('As senhas não são iguais.')
    expect(signUp).not.toHaveBeenCalled()
  })

  it('refuses a short password without calling Supabase', () => {
    show()
    fill({ password: 'short' })
    expect(screen.getByRole('alert')).toHaveTextContent('pelo menos 8 caracteres')
    expect(signUp).not.toHaveBeenCalled()
  })

  it.each([
    ['invalid_code', 'Código de convite inválido ou já usado.'],
    ['email_taken', 'Este e-mail já tem uma conta.'],
    ['weak_password', 'Senha fraca.'],
  ])('shows a pt-BR message for %s', async (code, message) => {
    signUp.mockResolvedValue(code)
    show()
    fill()
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
  })

  it('shows a generic error when sign-up throws', async () => {
    signUp.mockRejectedValue(new Error('network'))
    show()
    fill()
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível criar a conta.')
  })

  it('links back to the login and to the guide', () => {
    show()
    expect(screen.getByRole('link', { name: 'Já tenho conta' })).toHaveAttribute('href', '/login')
    expect(screen.getByRole('link', { name: 'Como funciona' })).toHaveAttribute('href', '/ajuda')
  })
})

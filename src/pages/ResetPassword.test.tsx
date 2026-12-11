import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthUser } from '../data/auth.ts'

const startPasswordRecovery = vi.fn()
const updatePassword = vi.fn()
vi.mock('../data/auth.ts', () => ({
  startPasswordRecovery: (...args: unknown[]) => startPasswordRecovery(...args),
  updatePassword: (...args: unknown[]) => updatePassword(...args),
}))

const { default: ResetPassword } = await import('./ResetPassword.tsx')

const user: AuthUser = { id: 'u1', email: 'a@example.com' }

function show(signedIn: AuthUser | null) {
  return render(
    <MemoryRouter initialEntries={['/redefinir-senha']}>
      <Routes>
        <Route path="/redefinir-senha" element={<ResetPassword user={signedIn} />} />
        <Route path="/" element={<h1>Início</h1>} />
      </Routes>
    </MemoryRouter>,
  )
}

function fill(password: string, confirm = password) {
  fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: password } })
  fireEvent.change(screen.getByLabelText('Confirmar nova senha'), { target: { value: confirm } })
  fireEvent.click(screen.getByRole('button', { name: 'Salvar e entrar' }))
}

beforeEach(() => {
  startPasswordRecovery.mockReset()
  updatePassword.mockReset()
  window.history.replaceState(null, '', '/redefinir-senha#access_token=at&refresh_token=rt&type=recovery')
})

describe('ResetPassword', () => {
  it('signs in with the link, clears it from the address and saves the new password', async () => {
    startPasswordRecovery.mockResolvedValue('ok')
    updatePassword.mockResolvedValue(null)
    show(null)
    expect(screen.getByText('Conferindo o link…')).toBeInTheDocument()
    await screen.findByRole('heading', { name: 'Criar nova senha' })
    expect(startPasswordRecovery).toHaveBeenCalledWith('#access_token=at&refresh_token=rt&type=recovery', '')
    expect(window.location.hash).toBe('')
    fill('novasenha123')
    await waitFor(() => expect(updatePassword).toHaveBeenCalledWith('novasenha123'))
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeInTheDocument()
  })

  it('refuses a short password and different passwords without calling Supabase', async () => {
    startPasswordRecovery.mockResolvedValue('ok')
    show(null)
    await screen.findByRole('heading', { name: 'Criar nova senha' })
    fill('curta')
    expect(screen.getByText('A senha precisa ter pelo menos 8 caracteres.')).toBeInTheDocument()
    fill('novasenha123', 'outrasenha123')
    expect(screen.getByText('As senhas não são iguais.')).toBeInTheDocument()
    expect(updatePassword).not.toHaveBeenCalled()
  })

  it.each([
    ['same_password', 'A nova senha precisa ser diferente da atual.'],
    ['weak_password', 'Senha fraca.'],
    ['expired', 'O link expirou.'],
  ])('shows a pt-BR message for %s', async (code, message) => {
    startPasswordRecovery.mockResolvedValue('ok')
    updatePassword.mockResolvedValue(code)
    show(null)
    await screen.findByRole('heading', { name: 'Criar nova senha' })
    fill('novasenha123')
    expect(await screen.findByText(new RegExp(message))).toBeInTheDocument()
  })

  it('an expired link offers a new one', async () => {
    startPasswordRecovery.mockResolvedValue('invalid')
    show(null)
    expect(await screen.findByRole('heading', { name: 'Link inválido ou expirado' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Pedir outro link' })).toHaveAttribute('href', '/esqueci-senha')
  })

  it('without a link: a signed-in user may change the password, a signed-out one is told the link is missing', async () => {
    startPasswordRecovery.mockResolvedValue('none')
    const { unmount } = show(user)
    expect(await screen.findByRole('heading', { name: 'Criar nova senha' })).toBeInTheDocument()
    unmount()
    show(null)
    expect(await screen.findByRole('heading', { name: 'Link inválido ou expirado' })).toBeInTheDocument()
  })
})

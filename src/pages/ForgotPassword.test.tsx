import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const requestPasswordReset = vi.fn()
vi.mock('../data/auth.ts', () => ({ requestPasswordReset: (...args: unknown[]) => requestPasswordReset(...args) }))

const { default: ForgotPassword } = await import('./ForgotPassword.tsx')

const show = () => render(<ForgotPassword />, { wrapper: MemoryRouter })

function submit(email: string) {
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: email } })
  fireEvent.click(screen.getByRole('button', { name: 'Enviar link' }))
}

beforeEach(() => {
  requestPasswordReset.mockReset()
})

describe('ForgotPassword', () => {
  it('sends the link and answers the same whether the email exists or not', async () => {
    requestPasswordReset.mockResolvedValue(null)
    show()
    submit(' a@example.com ')
    await waitFor(() => expect(requestPasswordReset).toHaveBeenCalledWith(expect.stringContaining('a@example.com')))
    expect(await screen.findByRole('status')).toHaveTextContent('Se houver uma conta com a@example.com')
    expect(screen.getByRole('link', { name: 'Voltar ao login' })).toHaveAttribute('href', '/login')
  })

  it('says when there were too many tries', async () => {
    requestPasswordReset.mockResolvedValue('rate_limited')
    show()
    submit('a@example.com')
    expect(await screen.findByRole('alert')).toHaveTextContent('Muitas tentativas.')
  })

  it('shows a generic error when the request throws', async () => {
    requestPasswordReset.mockRejectedValue(new Error('offline'))
    show()
    submit('a@example.com')
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível enviar o link.')
  })
})

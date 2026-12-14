import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const sendFeedback = vi.hoisted(() => vi.fn())
vi.mock('../data/feedback.ts', () => ({ sendFeedback }))

const { FeedbackButton } = await import('./FeedbackButton.tsx')

beforeEach(() => {
  sendFeedback.mockReset()
  sendFeedback.mockResolvedValue(null)
})

function openSheet() {
  render(
    <MemoryRouter initialEntries={['/mes/2026-12?aba=plano']}>
      <FeedbackButton className="btn" />
    </MemoryRouter>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Enviar sugestão' }))
  return within(screen.getByRole('dialog', { name: 'Enviar sugestão' }))
}

const write = (sheet: ReturnType<typeof openSheet>, value: string) =>
  fireEvent.change(sheet.getByLabelText('Mensagem'), { target: { value } })

describe('"Enviar sugestão"', () => {
  it('counts characters, stops at 2000 and says what goes along', () => {
    const sheet = openSheet()
    expect(sheet.getByText('0 de 2000 caracteres.')).toBeInTheDocument()
    expect(sheet.getByLabelText('Mensagem')).toHaveAttribute('maxlength', '2000')
    write(sheet, 'Olá')
    expect(sheet.getByText('3 de 2000 caracteres.')).toBeInTheDocument()
    expect(sheet.getByText('Vamos enviar junto: tela atual, versão do app e navegador')).toBeInTheDocument()
  })

  it('sends a suggestion by default, with the current screen, and thanks', async () => {
    const sheet = openSheet()
    write(sheet, 'Um gráfico por ano')
    fireEvent.click(sheet.getByRole('button', { name: 'Enviar' }))
    expect(await sheet.findByRole('status')).toHaveTextContent('Obrigado! Recebemos sua mensagem.')
    expect(sendFeedback).toHaveBeenCalledWith({ type: 'suggestion', message: 'Um gráfico por ano', route: '/mes/2026-12?aba=plano' })
    fireEvent.click(sheet.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('sends a problem', async () => {
    const sheet = openSheet()
    fireEvent.click(sheet.getByRole('radio', { name: 'Problema' }))
    write(sheet, 'Não abre')
    fireEvent.click(sheet.getByRole('button', { name: 'Enviar' }))
    await waitFor(() => expect(sendFeedback).toHaveBeenCalledWith(expect.objectContaining({ type: 'bug' })))
  })

  it('does not send a blank message', () => {
    const sheet = openSheet()
    write(sheet, '   ')
    fireEvent.click(sheet.getByRole('button', { name: 'Enviar' }))
    expect(sheet.getByText('Escreva sua mensagem.')).toBeInTheDocument()
    expect(sendFeedback).not.toHaveBeenCalled()
  })

  it('explains the daily limit and keeps what was typed', async () => {
    sendFeedback.mockResolvedValue('limit')
    const sheet = openSheet()
    write(sheet, 'Mais uma')
    fireEvent.click(sheet.getByRole('button', { name: 'Enviar' }))
    expect(await sheet.findByText('Você já enviou 10 mensagens hoje. Amanhã você pode enviar mais.')).toBeInTheDocument()
    expect(sheet.getByLabelText('Mensagem')).toHaveValue('Mais uma')
  })

  it('reports a failure to send', async () => {
    sendFeedback.mockRejectedValue(new Error('offline'))
    const sheet = openSheet()
    write(sheet, 'Oi')
    fireEvent.click(sheet.getByRole('button', { name: 'Enviar' }))
    expect(await sheet.findByText('Não foi possível enviar. Tente novamente.')).toBeInTheDocument()
  })
})

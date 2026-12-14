import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Feedback } from '../data/feedback.ts'

const updateFeedback = vi.hoisted(() => vi.fn())
vi.mock('../data/feedback.ts', () => ({ updateFeedback }))

const { FeedbackSection } = await import('./FeedbackSection.tsx')

// Fake values only.
const item = (overrides: Partial<Feedback> = {}): Feedback => ({
  id: 'f1',
  type: 'suggestion',
  message: 'Um gráfico por ano',
  status: 'new',
  adminNote: null,
  userEmail: 'a***@example.com',
  householdName: 'Casa A',
  route: '/mais',
  appVersion: '0123456789abcdef0123456789abcdef01234567',
  userAgent: 'Navegador 1.0',
  viewport: '390x844',
  createdAt: '2026-12-14T12:00:00Z',
  ...overrides,
})
const items = [
  item(),
  item({ id: 'f2', type: 'bug', message: 'Não abre', householdName: null, appVersion: null }),
  item({ id: 'f3', type: 'bug', message: 'Texto cortado', status: 'resolved', adminNote: 'Corrigido' }),
]
const onChanged = vi.fn()

beforeEach(() => {
  onChanged.mockReset()
  updateFeedback.mockReset()
  updateFeedback.mockResolvedValue(undefined)
})

const rows = () => within(screen.getByRole('list', { name: 'Mensagens' })).getAllByRole('listitem')

describe('Mensagens', () => {
  it('shows who (masked), where from, version, date, note and how many are new', () => {
    render(<FeedbackSection feedback={items} onChanged={onChanged} />)
    expect(screen.getByText('2 novas')).toBeInTheDocument()
    const [first, second, third] = rows()
    expect(first).toHaveTextContent('a***@example.com · Casa: Casa A · 14/12/2026')
    expect(first).toHaveTextContent('Tela: /mais · Versão: 0123456 · Janela: 390x844')
    expect(second).toHaveTextContent('Sem casa')
    expect(second).toHaveTextContent('Versão: não informada')
    expect(third).toHaveTextContent('Nota: Corrigido')
  })

  it('filters by type and status', () => {
    render(<FeedbackSection feedback={items} onChanged={onChanged} />)
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'bug' } })
    expect(rows()).toHaveLength(2)
    fireEvent.change(screen.getByLabelText('Situação'), { target: { value: 'new' } })
    expect(rows()).toHaveLength(1)
    expect(screen.getByText('Não abre')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Situação'), { target: { value: 'in_review' } })
    expect(screen.getByText('Nenhuma mensagem com esses filtros.')).toBeInTheDocument()
  })

  it('changes the status and adds a note', async () => {
    render(<FeedbackSection feedback={[item()]} onChanged={onChanged} />)
    fireEvent.click(screen.getByRole('button', { name: 'Alterar situação' }))
    const form = within(screen.getByRole('group', { name: 'Situação e nota' }))
    fireEvent.change(form.getByLabelText('Situação'), { target: { value: 'in_review' } })
    fireEvent.change(form.getByLabelText('Nota'), { target: { value: 'Ver em janeiro' } })
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(updateFeedback).toHaveBeenCalledWith('f1', 'in_review', 'Ver em janeiro'))
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
  })

  it('keeps the form open when saving fails', async () => {
    updateFeedback.mockRejectedValue(new Error('not_admin'))
    render(<FeedbackSection feedback={[item()]} onChanged={onChanged} />)
    fireEvent.click(screen.getByRole('button', { name: 'Alterar situação' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível concluir.')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('has an empty state without filters', () => {
    render(<FeedbackSection feedback={[]} onChanged={onChanged} />)
    expect(screen.getByText('Nenhuma mensagem ainda.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Tipo')).not.toBeInTheDocument()
  })
})

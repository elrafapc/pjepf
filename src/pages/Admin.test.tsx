import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccessRequest, AdminHousehold, InviteCode } from '../data/admin.ts'

const api = vi.hoisted(() => ({
  listRequests: vi.fn(),
  listCodes: vi.fn(),
  getSignupSettings: vi.fn(),
  approveRequest: vi.fn(),
  rejectRequest: vi.fn(),
  createInvite: vi.fn(),
  revokeCode: vi.fn(),
  setMasterCode: vi.fn(),
  setRequestsEnabled: vi.fn(),
  listHouseholds: vi.fn(),
  extendAccess: vi.fn(),
}))
vi.mock('../data/admin.ts', () => api)
const listFeedback = vi.hoisted(() => vi.fn())
vi.mock('../data/feedback.ts', () => ({ listFeedback, updateFeedback: vi.fn() }))

const { default: Admin } = await import('./Admin.tsx')

// Fake values only.
const request = (overrides: Partial<AccessRequest> = {}): AccessRequest => ({
  id: 'r1',
  type: 'access',
  name: 'Ana Teste',
  email: 'ana@example.com',
  message: 'Indicação da Bia',
  status: 'pending',
  createdAt: '2026-12-10T12:00:00Z',
  decidedAt: null,
  inviteCode: null,
  householdName: null,
  accessExpiresAt: null,
  ...overrides,
})

const household = (overrides: Partial<AdminHousehold> = {}): AdminHousehold => ({
  id: 'h1',
  name: 'Minha casa',
  memberEmails: ['ana@example.com', 'bia@example.com'],
  createdAt: '2026-10-01T12:00:00Z',
  accessExpiresAt: null,
  status: 'unlimited',
  ...overrides,
})

const code = (overrides: Partial<InviteCode> = {}): InviteCode => ({
  code: 'ABCD2345EFGH',
  email: 'bia@example.com',
  createsHousehold: true,
  createdAt: '2026-12-09T12:00:00Z',
  usedAt: null,
  revokedAt: null,
  ...overrides,
})

const writeText = vi.fn()

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset()
  listFeedback.mockReset()
  listFeedback.mockResolvedValue([])
  api.listRequests.mockResolvedValue([request(), request({ id: 'r2', email: 'old@example.com', status: 'approved' })])
  api.listCodes.mockResolvedValue([
    code(),
    code({ code: 'USED2345ABCD', email: 'c@example.com', usedAt: '2026-12-09T13:00:00Z' }),
    code({ code: 'REVK2345ABCD', email: 'd@example.com', revokedAt: '2026-12-09T13:00:00Z', createsHousehold: false }),
  ])
  api.getSignupSettings.mockResolvedValue({ requestsEnabled: true, hasMasterCode: true, updatedAt: '2026-12-08T12:00:00Z' })
  api.listHouseholds.mockResolvedValue([
    household(),
    household({ id: 'h2', name: 'Casa B', memberEmails: [], accessExpiresAt: '2026-01-05T12:00:00Z', status: 'expired' }),
  ])
  writeText.mockReset()
  writeText.mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
})

const show = () => render(<Admin />, { wrapper: MemoryRouter })
const section = (name: string) => screen.findByRole('region', { name })

describe('Admin', () => {
  it('lists only pending requests', async () => {
    show()
    const pending = await section('Pedidos pendentes')
    expect(within(pending).getByText('Ana Teste')).toBeInTheDocument()
    expect(within(pending).getByText('Indicação da Bia')).toBeInTheDocument()
    expect(within(pending).queryByText(/old@example.com/)).not.toBeInTheDocument()
  })

  it('approving shows the code and a ready message, both copyable', async () => {
    api.approveRequest.mockResolvedValue('NEWC2345ABCD')
    show()
    const pending = await section('Pedidos pendentes')
    fireEvent.click(within(pending).getByRole('button', { name: 'Aprovar' }))
    const issued = await within(pending).findByRole('group', { name: 'Convite para ana@example.com' })
    expect(api.approveRequest).toHaveBeenCalledWith('r1', { kind: 'days', days: 60 })
    expect(within(issued).getByText('NEWC2345ABCD')).toBeInTheDocument()
    const message = within(issued).getByLabelText('Mensagem para enviar') as HTMLTextAreaElement
    expect(message.value).toContain('https://pjepf.com.br/cadastro')
    expect(message.value).toContain('NEWC2345ABCD')
    expect(message.value).toContain('ana@example.com')
    fireEvent.click(within(issued).getByRole('button', { name: 'Copiar código' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('NEWC2345ABCD'))
    expect(await within(issued).findByRole('button', { name: 'Copiado ✓' })).toBeInTheDocument()
    fireEvent.click(within(issued).getByRole('button', { name: 'Copiar mensagem' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(message.value))
    // The list reloads after the decision.
    expect(api.listRequests).toHaveBeenCalledTimes(2)
  })

  it('rejecting asks once more', async () => {
    api.rejectRequest.mockResolvedValue(undefined)
    show()
    const pending = await section('Pedidos pendentes')
    fireEvent.click(within(pending).getByRole('button', { name: 'Recusar' }))
    expect(api.rejectRequest).not.toHaveBeenCalled()
    fireEvent.click(within(pending).getByRole('button', { name: 'Confirmar recusa' }))
    await waitFor(() => expect(api.rejectRequest).toHaveBeenCalledWith('r1'))
  })

  it('generates an invite for an email and a household choice', async () => {
    api.createInvite.mockResolvedValue('INVT2345ABCD')
    show()
    const invite = await section('Gerar convite')
    fireEvent.change(within(invite).getByLabelText('E-mail'), { target: { value: ' Bia@Example.com ' } })
    fireEvent.click(within(invite).getByRole('radio', { name: 'Entrar numa casa existente' }))
    expect(within(invite).getByText(/A conta é criada sem casa/)).toBeInTheDocument()
    fireEvent.click(within(invite).getByRole('button', { name: 'Gerar convite' }))
    expect(within(invite).queryByLabelText('Prazo de acesso')).not.toBeInTheDocument()
    await waitFor(() => expect(api.createInvite).toHaveBeenCalledWith('bia@example.com', false, { kind: 'days', days: 60 }))
    expect(await within(invite).findByText('INVT2345ABCD')).toBeInTheDocument()
  })

  it('a new household invite carries the chosen period', async () => {
    api.createInvite.mockResolvedValue('INVT2345ABCD')
    show()
    const invite = await section('Gerar convite')
    fireEvent.change(within(invite).getByLabelText('E-mail'), { target: { value: 'bia@example.com' } })
    fireEvent.change(within(invite).getByLabelText('Prazo de acesso'), { target: { value: 'd365' } })
    fireEvent.click(within(invite).getByRole('button', { name: 'Gerar convite' }))
    await waitFor(() => expect(api.createInvite).toHaveBeenCalledWith('bia@example.com', true, { kind: 'days', days: 365 }))
  })

  it('asks for a date when the period is "Até uma data"', async () => {
    show()
    const invite = await section('Gerar convite')
    fireEvent.change(within(invite).getByLabelText('E-mail'), { target: { value: 'bia@example.com' } })
    fireEvent.change(within(invite).getByLabelText('Prazo de acesso'), { target: { value: 'until' } })
    fireEvent.click(within(invite).getByRole('button', { name: 'Gerar convite' }))
    expect(within(invite).getByText('Escolha uma data a partir de hoje.')).toBeInTheDocument()
    expect(api.createInvite).not.toHaveBeenCalled()
    fireEvent.change(within(invite).getByLabelText('Até o dia'), { target: { value: '2099-06-30' } })
    fireEvent.click(within(invite).getByRole('button', { name: 'Gerar convite' }))
    await waitFor(() => expect(api.createInvite).toHaveBeenCalledWith('bia@example.com', true, { kind: 'until', date: '2099-06-30' }))
  })

  it('tags renewal requests and approves them without a code', async () => {
    api.listRequests.mockResolvedValue([
      request({ id: 'r9', type: 'renewal', householdName: 'Casa B', accessExpiresAt: '2026-12-15T12:00:00Z', message: null }),
    ])
    api.approveRequest.mockResolvedValue(null)
    show()
    const pending = await section('Pedidos pendentes')
    expect(within(pending).getByText('Renovação')).toBeInTheDocument()
    expect(within(pending).getByText(/Casa: Casa B · acesso até/)).toBeInTheDocument()
    fireEvent.change(within(pending).getByLabelText('Prazo de acesso'), { target: { value: 'd90' } })
    fireEvent.click(within(pending).getByRole('button', { name: 'Aprovar' }))
    await waitFor(() => expect(api.approveRequest).toHaveBeenCalledWith('r9', { kind: 'days', days: 90 }))
    expect(await within(pending).findByRole('status')).toHaveTextContent('Renovação aprovada para Casa B.')
  })

  it('lists households with members and status, and changes the access', async () => {
    api.extendAccess.mockResolvedValue(null)
    show()
    const casas = await section('Casas')
    const rows = within(casas).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]!).getByText('ana@example.com, bia@example.com')).toBeInTheDocument()
    expect(within(rows[0]!).getByText('Sem prazo')).toBeInTheDocument()
    expect(within(rows[1]!).getByText('Sem membros')).toBeInTheDocument()
    expect(within(rows[1]!).getByText(/Expirou em/)).toBeInTheDocument()
    fireEvent.click(within(rows[1]!).getByRole('button', { name: 'Alterar prazo' }))
    fireEvent.change(within(rows[1]!).getByLabelText('Prazo de acesso'), { target: { value: 'none' } })
    expect(within(rows[1]!).getByText('Novo prazo: Sem prazo')).toBeInTheDocument()
    fireEvent.click(within(rows[1]!).getByRole('button', { name: 'Salvar prazo' }))
    await waitFor(() => expect(api.extendAccess).toHaveBeenCalledWith('h2', { kind: 'none' }))
    await waitFor(() => expect(api.listHouseholds).toHaveBeenCalledTimes(2))
  })

  it('refuses an invalid email without calling the database', async () => {
    show()
    const invite = await section('Gerar convite')
    fireEvent.change(within(invite).getByLabelText('E-mail'), { target: { value: 'nope' } })
    fireEvent.click(within(invite).getByRole('button', { name: 'Gerar convite' }))
    expect(within(invite).getByRole('alert')).toHaveTextContent('E-mail inválido.')
    expect(api.createInvite).not.toHaveBeenCalled()
  })

  it('lists codes with their state and lets only unused ones be revoked', async () => {
    api.revokeCode.mockResolvedValue(undefined)
    show()
    const codes = await section('Códigos')
    const rows = within(codes).getAllByRole('listitem')
    expect(rows).toHaveLength(3)
    expect(within(rows[0]!).getByText('Sem uso')).toBeInTheDocument()
    expect(within(rows[1]!).getByText('Usado')).toBeInTheDocument()
    expect(within(rows[2]!).getByText('Revogado')).toBeInTheDocument()
    expect(within(rows[2]!).getByText(/casa existente/)).toBeInTheDocument()
    expect(within(codes).getAllByRole('button', { name: 'Revogar' })).toHaveLength(1)
    fireEvent.click(within(rows[0]!).getByRole('button', { name: 'Revogar' }))
    fireEvent.click(within(rows[0]!).getByRole('button', { name: 'Confirmar revogação' }))
    await waitFor(() => expect(api.revokeCode).toHaveBeenCalledWith('ABCD2345EFGH'))
  })

  it('sets a new general code and refuses a short one', async () => {
    api.setMasterCode.mockResolvedValue(undefined)
    show()
    const master = await section('Código geral')
    const input = within(master).getByLabelText('Novo código geral')
    fireEvent.change(input, { target: { value: 'ab cd' } })
    fireEvent.click(within(master).getByRole('button', { name: 'Salvar código geral' }))
    expect(within(master).getByRole('alert')).toHaveTextContent('pelo menos 8 caracteres')
    expect(api.setMasterCode).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: 'NOVO CODIGO 2027' } })
    fireEvent.click(within(master).getByRole('button', { name: 'Salvar código geral' }))
    await waitFor(() => expect(api.setMasterCode).toHaveBeenCalledWith('NOVO CODIGO 2027'))
    expect(await within(master).findByRole('status')).toHaveTextContent('Código geral salvo.')
  })

  it('turns requests off and on', async () => {
    api.setRequestsEnabled.mockResolvedValue(undefined)
    show()
    const master = await section('Código geral')
    expect(within(master).getByText('✓ Pedidos abertos')).toBeInTheDocument()
    fireEvent.click(within(master).getByRole('button', { name: 'Fechar pedidos' }))
    await waitFor(() => expect(api.setRequestsEnabled).toHaveBeenCalledWith(false))
  })

  it('warns when no general code is set', async () => {
    api.getSignupSettings.mockResolvedValue({ requestsEnabled: false, hasMasterCode: false, updatedAt: '2026-12-08T12:00:00Z' })
    show()
    const master = await section('Código geral')
    expect(within(master).getByText(/Nenhum código geral definido/)).toBeInTheDocument()
    expect(within(master).getByRole('button', { name: 'Abrir pedidos' })).toBeInTheDocument()
  })

  it('/admin#mensagens scrolls to Mensagens once loaded, and not again after a change', async () => {
    const scrolled: string[] = []
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this.id)
    })
    api.setRequestsEnabled.mockResolvedValue(undefined)
    render(
      <MemoryRouter initialEntries={['/admin#mensagens']}>
        <Admin />
      </MemoryRouter>,
    )
    const messages = await section('Mensagens')
    expect(within(messages).getByText('Nenhuma mensagem ainda.')).toBeInTheDocument()
    expect(scrolled).toEqual(['mensagens'])
    fireEvent.click(screen.getByRole('button', { name: 'Fechar pedidos' }))
    await waitFor(() => expect(listFeedback).toHaveBeenCalledTimes(2))
    expect(scrolled).toEqual(['mensagens'])
    delete (Element.prototype as Partial<Element>).scrollIntoView
  })

  it('shows an error with retry when loading fails', async () => {
    api.listRequests.mockRejectedValueOnce(new Error('not_admin'))
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o admin.')
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await section('Pedidos pendentes')).toBeInTheDocument()
  })
})

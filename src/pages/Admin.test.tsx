import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccessRequest, InviteCode } from '../data/admin.ts'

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
}))
vi.mock('../data/admin.ts', () => api)

const { default: Admin } = await import('./Admin.tsx')

// Fake values only.
const request = (overrides: Partial<AccessRequest> = {}): AccessRequest => ({
  id: 'r1',
  name: 'Ana Teste',
  email: 'ana@example.com',
  message: 'Indicação da Bia',
  status: 'pending',
  createdAt: '2026-12-10T12:00:00Z',
  decidedAt: null,
  inviteCode: null,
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
  api.listRequests.mockResolvedValue([request(), request({ id: 'r2', email: 'old@example.com', status: 'approved' })])
  api.listCodes.mockResolvedValue([
    code(),
    code({ code: 'USED2345ABCD', email: 'c@example.com', usedAt: '2026-12-09T13:00:00Z' }),
    code({ code: 'REVK2345ABCD', email: 'd@example.com', revokedAt: '2026-12-09T13:00:00Z', createsHousehold: false }),
  ])
  api.getSignupSettings.mockResolvedValue({ requestsEnabled: true, hasMasterCode: true, updatedAt: '2026-12-08T12:00:00Z' })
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
    expect(api.approveRequest).toHaveBeenCalledWith('r1')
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
    await waitFor(() => expect(api.createInvite).toHaveBeenCalledWith('bia@example.com', false))
    expect(await within(invite).findByText('INVT2345ABCD')).toBeInTheDocument()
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

  it('shows an error with retry when loading fails', async () => {
    api.listRequests.mockRejectedValueOnce(new Error('not_admin'))
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o admin.')
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await section('Pedidos pendentes')).toBeInTheDocument()
  })
})

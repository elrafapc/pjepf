import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Member, MemberInvite } from '../domain/members.ts'

const api = vi.hoisted(() => ({
  listMembers: vi.fn(),
  listMemberInvites: vi.fn(),
  createMemberInvite: vi.fn(),
  cancelMemberInvite: vi.fn(),
  removeMember: vi.fn(),
  setDisplayName: vi.fn(),
}))
vi.mock('../data/members.ts', async (original) => ({
  MemberError: (await original<typeof import('../data/members.ts')>()).MemberError,
  ...api,
}))

const { default: Members } = await import('./Members.tsx')
const { AuthorsContext } = await import('../components/authors.ts')
const { MemberError } = await import('../data/members.ts')

const ana: Member = { userId: 'u1', name: 'Ana', email: 'ana@example.com', joinedAt: '2026-12-01T12:00:00Z', isMe: true }
const bia: Member = { userId: 'u2', name: 'Bia', email: 'b***@example.com', joinedAt: '2026-12-02T12:00:00Z', isMe: false }
const invite = (over: Partial<MemberInvite> = {}): MemberInvite => ({
  code: 'ABCD2345EFGH',
  email: 'caio@example.com',
  createdAt: '2026-12-10T12:00:00Z',
  status: 'pending',
  isMine: true,
  ...over,
})

const reloadAuthors = vi.fn()
const writeText = vi.fn()

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue(undefined)
  reloadAuthors.mockReset()
  writeText.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  api.listMembers.mockResolvedValue([ana, bia])
  api.listMemberInvites.mockResolvedValue([])
})

function renderPage() {
  render(
    <AuthorsContext.Provider value={{ members: [], reload: reloadAuthors }}>
      <Members />
    </AuthorsContext.Provider>,
  )
}
const people = async () => within(await screen.findByRole('list', { name: 'Pessoas' }))
const inviteFor = async (email: string) => {
  fireEvent.change(await screen.findByLabelText('E-mail'), { target: { value: email } })
  fireEvent.click(screen.getByRole('button', { name: 'Gerar convite' }))
}

describe('Membros', () => {
  it('lists the members; only the others can be removed', async () => {
    renderPage()
    const list = await people()
    expect(list.getByText('Você')).toBeInTheDocument()
    expect(list.getByText(/b\*\*\*@example\.com · desde 02\/12\/2026/)).toBeInTheDocument()
    expect(screen.getByText('2 de 5')).toBeInTheDocument()
    expect(list.getAllByRole('button', { name: /^Remover/ })).toHaveLength(1)
  })

  it('removes only after a confirmation that says what happens', async () => {
    renderPage()
    fireEvent.click((await people()).getByRole('button', { name: 'Remover Bia' }))
    expect(screen.getByText(/Bia deixa de ver os dados desta casa/)).toBeInTheDocument()
    expect(api.removeMember).not.toHaveBeenCalled()
    api.listMembers.mockResolvedValue([ana])
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }))
    await screen.findByText('1 de 5')
    expect(api.removeMember).toHaveBeenCalledWith('u2')
    expect(reloadAuthors).toHaveBeenCalled()
  })

  it('creates an invite and shows the code with a ready message to copy', async () => {
    api.createMemberInvite.mockResolvedValue('ABCD2345EFGH')
    renderPage()
    await screen.findByText('Nenhum convite pendente.')
    api.listMemberInvites.mockResolvedValue([invite()])
    await inviteFor(' Caio@Example.com ')
    const box = within(await screen.findByRole('group', { name: 'Convite para caio@example.com' }))
    expect(api.createMemberInvite).toHaveBeenCalledWith('caio@example.com')
    expect(box.getByText('ABCD2345EFGH')).toBeInTheDocument()
    const message = (box.getByLabelText('Mensagem para enviar') as HTMLTextAreaElement).value
    expect(message).toContain('pjepf.com.br/cadastro')
    expect(message).toContain('ABCD2345EFGH')
    fireEvent.click(box.getByRole('button', { name: 'Copiar mensagem' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(message))
  })

  it('checks the e-mail before asking the database', async () => {
    renderPage()
    await inviteFor('caio')
    expect(screen.getByText('E-mail inválido.')).toBeInTheDocument()
    expect(api.createMemberInvite).not.toHaveBeenCalled()
  })

  it.each([
    ['email_has_account', /já tem uma conta/],
    ['invite_pending', /Já existe um convite pendente/],
    ['invite_limit', /10 convites pendentes/],
    ['unknown', /Não foi possível concluir/],
  ] as const)('explains a refused invite: %s', async (reason, message) => {
    api.createMemberInvite.mockRejectedValue(new MemberError(reason, reason))
    renderPage()
    await inviteFor('caio@example.com')
    expect(await screen.findByText(message)).toBeInTheDocument()
  })

  it('shows a pending invite again and cancels it; used and cancelled ones are not listed', async () => {
    api.listMemberInvites.mockResolvedValue([invite(), invite({ code: null, email: 'd***@example.com', status: 'used' })])
    renderPage()
    const list = within(await screen.findByRole('list', { name: 'Convites pendentes' }))
    expect(list.getAllByRole('listitem')).toHaveLength(1)
    fireEvent.click(list.getByRole('button', { name: 'Ver convite' }))
    expect(list.getByText('ABCD2345EFGH')).toBeInTheDocument()
    fireEvent.click(list.getByRole('button', { name: 'Cancelar convite' }))
    api.listMemberInvites.mockResolvedValue([])
    fireEvent.click(list.getByRole('button', { name: 'Confirmar cancelamento' }))
    expect(await screen.findByText('Nenhum convite pendente.')).toBeInTheDocument()
    expect(api.cancelMemberInvite).toHaveBeenCalledWith('ABCD2345EFGH')
  })

  it('has no invite form with 5 members', async () => {
    api.listMembers.mockResolvedValue([ana, ...['2', '3', '4', '5'].map((id) => ({ ...bia, userId: `u${id}` }))])
    renderPage()
    expect(await screen.findByText('A casa já tem 5 pessoas, o máximo.')).toBeInTheDocument()
    expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument()
  })

  it('changes the own name', async () => {
    renderPage()
    fireEvent.click((await people()).getByRole('button', { name: 'Alterar meu nome' }))
    const field = screen.getByLabelText('Seu nome')
    expect(field).toHaveValue('Ana')
    fireEvent.change(field, { target: { value: ' ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(screen.getByText('Informe o nome.')).toBeInTheDocument()
    fireEvent.change(field, { target: { value: 'Ana B' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(screen.queryByLabelText('Seu nome')).not.toBeInTheDocument())
    expect(api.setDisplayName).toHaveBeenCalledWith('Ana B')
    expect(reloadAuthors).toHaveBeenCalled()
  })

  it('a user without a household sees no form; a failure can be tried again', async () => {
    api.listMembers.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([])
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('Sua conta ainda não faz parte de um domicílio.')).toBeInTheDocument()
    expect(api.listMemberInvites).not.toHaveBeenCalled()
  })
})

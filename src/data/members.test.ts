import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('./client.ts', () => ({ getClient: () => ({ rpc }) }))

const members = await import('./members.ts')

beforeEach(() => {
  rpc.mockReset()
  rpc.mockResolvedValue({ data: null, error: null })
})

describe('members', () => {
  it('lists members and invites', async () => {
    rpc.mockResolvedValueOnce({
      data: [{ user_id: 'u1', name: 'Ana', email: 'ana@example.com', joined_at: '2026-12-01T10:00:00Z', is_me: true }],
      error: null,
    })
    expect(await members.listMembers()).toEqual([
      { userId: 'u1', name: 'Ana', email: 'ana@example.com', joinedAt: '2026-12-01T10:00:00Z', isMe: true },
    ])
    rpc.mockResolvedValueOnce({
      data: [{ code: null, email: 'b***@example.com', created_at: '2026-12-02T10:00:00Z', status: 'used', is_mine: true }],
      error: null,
    })
    expect(await members.listMemberInvites()).toEqual([
      { code: null, email: 'b***@example.com', createdAt: '2026-12-02T10:00:00Z', status: 'used', isMine: true },
    ])
  })

  it('a user without a household has no members; any other failure throws', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'not_member' } })
    expect(await members.listMembers()).toEqual([])
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } })
    await expect(members.listMembers()).rejects.toMatchObject({ reason: 'unknown' })
  })

  it('invites by a clean e-mail and returns the code', async () => {
    rpc.mockResolvedValue({ data: 'ABCD2345EFGH', error: null })
    expect(await members.createMemberInvite(' Bia@Example.com ')).toBe('ABCD2345EFGH')
    expect(rpc).toHaveBeenCalledWith('create_member_invite', { p_email: 'bia@example.com' })
  })

  it('cancels, removes and renames', async () => {
    await members.cancelMemberInvite('ABCD2345EFGH')
    expect(rpc).toHaveBeenLastCalledWith('cancel_member_invite', { p_code: 'ABCD2345EFGH' })
    await members.removeMember('u2')
    expect(rpc).toHaveBeenLastCalledWith('remove_member', { p_user_id: 'u2' })
    await members.setDisplayName(' Ana ')
    expect(rpc).toHaveBeenLastCalledWith('set_display_name', { p_name: 'Ana' })
  })

  it.each(['member_limit', 'invite_limit', 'email_has_account', 'invite_pending', 'access_expired'])(
    'says why an invite was refused: %s',
    async (reason) => {
      rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: reason } })
      const failure = await members.createMemberInvite('bia@example.com').catch((error: unknown) => error)
      expect(failure).toBeInstanceOf(members.MemberError)
      expect(failure).toMatchObject({ reason })
    },
  )
})

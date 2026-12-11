import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('./client.ts', () => ({ getClient: () => ({ rpc }) }))

const admin = await import('./admin.ts')

beforeEach(() => {
  rpc.mockReset()
})

describe('isAdmin', () => {
  it('is true only when the RPC says so', async () => {
    rpc.mockResolvedValue({ data: true, error: null })
    expect(await admin.isAdmin()).toBe(true)
    expect(rpc).toHaveBeenCalledWith('is_admin')
    rpc.mockResolvedValue({ data: false, error: null })
    expect(await admin.isAdmin()).toBe(false)
  })

  it('throws on an error', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
    await expect(admin.isAdmin()).rejects.toThrow('boom')
  })
})

describe('requestAccess', () => {
  const input = { name: ' Ana ', email: ' Ana@Example.com ', masterCode: 'geral 123', message: '  ' }

  it('sends trimmed values, a lower-case email and no empty message', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    expect(await admin.requestAccess(input)).toBeNull()
    expect(rpc).toHaveBeenCalledWith('request_access', {
      p_name: 'Ana',
      p_email: 'ana@example.com',
      p_master_code: 'geral 123',
      p_message: null,
    })
  })

  it.each([
    ['request_refused', 'refused'],
    ['request_invalid', 'invalid'],
    ['request_limit', 'limit'],
    ['something else', 'unknown'],
  ])('maps %s to %s', async (message, expected) => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message } })
    expect(await admin.requestAccess(input)).toBe(expected)
  })
})

describe('admin calls', () => {
  it('approve returns the new code', async () => {
    rpc.mockResolvedValue({ data: 'ABCD2345EFGH', error: null })
    expect(await admin.approveRequest('r1')).toBe('ABCD2345EFGH')
    expect(rpc).toHaveBeenCalledWith('approve_request', { p_id: 'r1' })
  })

  it('a refused call throws an AdminError with the reason', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'not_admin' } })
    const failure = await admin.rejectRequest('r1').catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(admin.AdminError)
    expect((failure as InstanceType<typeof admin.AdminError>).reason).toBe('not_admin')
  })

  it('createInvite sends a lower-case email and the household choice', async () => {
    rpc.mockResolvedValue({ data: 'CODE2345ABCD', error: null })
    expect(await admin.createInvite(' Bia@Example.com ', false)).toBe('CODE2345ABCD')
    expect(rpc).toHaveBeenCalledWith('create_invite', { p_email: 'bia@example.com', p_creates_household: false })
  })

  it('lists requests and codes in app shape', async () => {
    rpc.mockResolvedValueOnce({
      data: [
        {
          id: 'r1',
          name: 'Ana',
          email: 'ana@example.com',
          message: null,
          status: 'pending',
          created_at: '2026-12-01T10:00:00Z',
          decided_at: null,
          invite_code: null,
        },
      ],
      error: null,
    })
    expect(await admin.listRequests()).toEqual([
      {
        id: 'r1',
        name: 'Ana',
        email: 'ana@example.com',
        message: null,
        status: 'pending',
        createdAt: '2026-12-01T10:00:00Z',
        decidedAt: null,
        inviteCode: null,
      },
    ])
    rpc.mockResolvedValueOnce({
      data: [
        {
          code: 'X',
          email: 'a@example.com',
          creates_household: true,
          created_at: '2026-12-01T10:00:00Z',
          used_at: null,
          revoked_at: null,
        },
      ],
      error: null,
    })
    expect(await admin.listCodes()).toEqual([
      { code: 'X', email: 'a@example.com', createsHousehold: true, createdAt: '2026-12-01T10:00:00Z', usedAt: null, revokedAt: null },
    ])
  })

  it('reads the settings row', async () => {
    rpc.mockResolvedValue({ data: [{ requests_enabled: true, has_master_code: true, updated_at: '2026-12-01T10:00:00Z' }], error: null })
    expect(await admin.getSignupSettings()).toEqual({ requestsEnabled: true, hasMasterCode: true, updatedAt: '2026-12-01T10:00:00Z' })
  })

  it('sets the general code and the requests switch', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    await admin.setMasterCode('NOVOCODIGO')
    expect(rpc).toHaveBeenCalledWith('set_master_code', { p_code: 'NOVOCODIGO' })
    await admin.setRequestsEnabled(false)
    expect(rpc).toHaveBeenCalledWith('set_requests_enabled', { p_enabled: false })
    await admin.revokeCode('ABC')
    expect(rpc).toHaveBeenCalledWith('revoke_code', { p_code: 'ABC' })
  })
})

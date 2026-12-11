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
  it('approve returns the new code, with 60 days by default', async () => {
    rpc.mockResolvedValue({ data: 'ABCD2345EFGH', error: null })
    expect(await admin.approveRequest('r1')).toBe('ABCD2345EFGH')
    expect(rpc).toHaveBeenCalledWith('approve_request', { p_id: 'r1', p_access_days: 60, p_access_until: null })
  })

  it('approve sends the chosen period; a renewal returns no code', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    expect(await admin.approveRequest('r2', { kind: 'until', date: '2027-06-30' })).toBeNull()
    expect(rpc).toHaveBeenCalledWith('approve_request', { p_id: 'r2', p_access_days: null, p_access_until: '2027-06-30' })
    await admin.approveRequest('r3', { kind: 'none' })
    expect(rpc).toHaveBeenCalledWith('approve_request', { p_id: 'r3', p_access_days: null, p_access_until: null })
  })

  it('a refused call throws an AdminError with the reason', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'not_admin' } })
    const failure = await admin.rejectRequest('r1').catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(admin.AdminError)
    expect((failure as InstanceType<typeof admin.AdminError>).reason).toBe('not_admin')
  })

  it('createInvite sends a lower-case email, the household choice and the period', async () => {
    rpc.mockResolvedValue({ data: 'CODE2345ABCD', error: null })
    expect(await admin.createInvite(' Bia@Example.com ', false)).toBe('CODE2345ABCD')
    expect(rpc).toHaveBeenCalledWith('create_invite', {
      p_email: 'bia@example.com',
      p_creates_household: false,
      p_access_days: 60,
      p_access_until: null,
    })
    await admin.createInvite('bia@example.com', true, { kind: 'days', days: 90 })
    expect(rpc).toHaveBeenLastCalledWith('create_invite', {
      p_email: 'bia@example.com',
      p_creates_household: true,
      p_access_days: 90,
      p_access_until: null,
    })
  })

  it('lists households and changes their access', async () => {
    rpc.mockResolvedValueOnce({
      data: [
        {
          id: 'h1',
          name: 'Minha casa',
          member_emails: ['ana@example.com'],
          created_at: '2026-12-01T10:00:00Z',
          access_expires_at: '2027-01-30T10:00:00Z',
          status: 'active',
        },
      ],
      error: null,
    })
    expect(await admin.listHouseholds()).toEqual([
      {
        id: 'h1',
        name: 'Minha casa',
        memberEmails: ['ana@example.com'],
        createdAt: '2026-12-01T10:00:00Z',
        accessExpiresAt: '2027-01-30T10:00:00Z',
        status: 'active',
      },
    ])
    rpc.mockResolvedValueOnce({ data: '2027-03-01T10:00:00Z', error: null })
    expect(await admin.extendAccess('h1', { kind: 'days', days: 30 })).toBe('2027-03-01T10:00:00Z')
    expect(rpc).toHaveBeenLastCalledWith('extend_access', { p_household_id: 'h1', p_access_days: 30, p_access_until: null })
    rpc.mockResolvedValueOnce({ data: null, error: null })
    expect(await admin.extendAccess('h1', { kind: 'none' })).toBeNull()
  })

  it('a non-admin cannot extend access', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'not_admin' } })
    await expect(admin.extendAccess('h1', { kind: 'days', days: 30 })).rejects.toBeInstanceOf(admin.AdminError)
  })

  it('lists requests and codes in app shape', async () => {
    rpc.mockResolvedValueOnce({
      data: [
        {
          id: 'r1',
          type: 'renewal',
          name: 'Ana',
          email: 'ana@example.com',
          message: null,
          status: 'pending',
          created_at: '2026-12-01T10:00:00Z',
          decided_at: null,
          invite_code: null,
          household_id: 'h1',
          household_name: 'Minha casa',
          access_expires_at: '2026-12-05T10:00:00Z',
        },
      ],
      error: null,
    })
    expect(await admin.listRequests()).toEqual([
      {
        id: 'r1',
        type: 'renewal',
        name: 'Ana',
        email: 'ana@example.com',
        message: null,
        status: 'pending',
        createdAt: '2026-12-01T10:00:00Z',
        decidedAt: null,
        inviteCode: null,
        householdName: 'Minha casa',
        accessExpiresAt: '2026-12-05T10:00:00Z',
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

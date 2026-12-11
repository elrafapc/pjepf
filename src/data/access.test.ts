import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase } from '../test/fakeSupabase.ts'

const fake = vi.hoisted(() => ({ client: null as unknown as ReturnType<typeof createFakeSupabase>['client'] }))
const rpc = vi.fn()
vi.mock('./client.ts', () => ({ getClient: () => ({ from: fake.client.from.bind(fake.client), rpc }) }))

const { getAccess, requestRenewal } = await import('./access.ts')

let db: ReturnType<typeof createFakeSupabase>

beforeEach(() => {
  db = createFakeSupabase()
  fake.client = db.client
  rpc.mockReset()
})

describe('getAccess', () => {
  it('is null without a household', async () => {
    expect(await getAccess()).toBeNull()
  })

  it('reads the expiry, null meaning none', async () => {
    db.seed('households', [{ id: 'h1', access_expires_at: '2027-02-09T12:00:00Z' }])
    expect(await getAccess()).toEqual({ householdId: 'h1', expiresAt: '2027-02-09T12:00:00Z' })
  })
})

describe('requestRenewal', () => {
  it('sends the trimmed message, or null', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    expect(await requestRenewal('  mais tempo ')).toBeNull()
    expect(rpc).toHaveBeenCalledWith('request_renewal', { p_message: 'mais tempo' })
    await requestRenewal('   ')
    expect(rpc).toHaveBeenLastCalledWith('request_renewal', { p_message: null })
  })

  it('maps the refusals', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'renewal_not_needed' } })
    expect(await requestRenewal('')).toBe('not_needed')
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'request_invalid' } })
    expect(await requestRenewal('')).toBe('invalid')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'not_member' } })
    expect(await requestRenewal('')).toBe('unknown')
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})

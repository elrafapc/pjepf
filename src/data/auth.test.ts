import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = {
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(),
}

vi.mock('./client.ts', () => ({ getClient: () => ({ auth }) }))

const { signIn, signOut, onAuthChange } = await import('./auth.ts')

beforeEach(() => {
  vi.clearAllMocks()
})

describe('signIn', () => {
  it('returns null on success and trims the email', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null })
    expect(await signIn(' a@example.com ', 'secret')).toBeNull()
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@example.com', password: 'secret' })
  })

  it('maps invalid credentials', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { code: 'invalid_credentials' } })
    expect(await signIn('a@example.com', 'wrong')).toBe('invalid_credentials')
  })

  it('maps any other error to unknown', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { code: 'over_request_rate_limit' } })
    expect(await signIn('a@example.com', 'x')).toBe('unknown')
  })
})

describe('signOut', () => {
  it('signs out of Supabase', async () => {
    auth.signOut.mockResolvedValue({ error: null })
    await signOut()
    expect(auth.signOut).toHaveBeenCalled()
  })
})

describe('onAuthChange', () => {
  it('maps the session to a user and unsubscribes', () => {
    const unsubscribe = vi.fn()
    auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe } } })
    const callback = vi.fn()

    const stop = onAuthChange(callback)
    const listener = auth.onAuthStateChange.mock.calls[0]![0]
    listener('INITIAL_SESSION', { user: { id: 'u1', email: 'a@example.com' } })
    listener('SIGNED_OUT', null)

    expect(callback).toHaveBeenNthCalledWith(1, { id: 'u1', email: 'a@example.com' })
    expect(callback).toHaveBeenNthCalledWith(2, null)
    stop()
    expect(unsubscribe).toHaveBeenCalled()
  })
})

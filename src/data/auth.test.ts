import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = {
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(),
}

vi.mock('./client.ts', () => ({ getClient: () => ({ auth }) }))

const { signIn, signUp, normalizeInviteCode, signOut, onAuthChange } = await import('./auth.ts')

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

  it('maps an unconfirmed email', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { code: 'email_not_confirmed' } })
    expect(await signIn('a@example.com', 'secret')).toBe('email_not_confirmed')
  })

  it('maps any other error to unknown', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { code: 'over_request_rate_limit' } })
    expect(await signIn('a@example.com', 'x')).toBe('unknown')
  })
})

describe('signUp', () => {
  const created = { data: { user: { id: 'u1', identities: [{ id: 'i1' }] } }, error: null }

  it('sends the normalized invite code in the user metadata and returns null', async () => {
    auth.signUp.mockResolvedValue(created)
    expect(await signUp(' a@example.com ', 'longsecret', ' abcd 1234ef ')).toBeNull()
    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'a@example.com',
      password: 'longsecret',
      options: { data: { invite_code: 'ABCD1234EF' }, emailRedirectTo: `${window.location.origin}/login` },
    })
  })

  it('reads the trigger refusal as an invalid code', async () => {
    auth.signUp.mockResolvedValue({ data: { user: null }, error: { code: 'unexpected_failure', message: 'Database error saving new user' } })
    expect(await signUp('a@example.com', 'longsecret', 'X')).toBe('invalid_code')
    auth.signUp.mockResolvedValue({ data: { user: null }, error: { message: 'Database error saving new user' } })
    expect(await signUp('a@example.com', 'longsecret', 'X')).toBe('invalid_code')
  })

  it('reports an email that already has an account, also when Supabase hides it', async () => {
    auth.signUp.mockResolvedValue({ data: { user: null }, error: { code: 'user_already_exists' } })
    expect(await signUp('a@example.com', 'longsecret', 'X')).toBe('email_taken')
    auth.signUp.mockResolvedValue({ data: { user: { id: 'u1', identities: [] } }, error: null })
    expect(await signUp('a@example.com', 'longsecret', 'X')).toBe('email_taken')
  })

  it('maps weak password, invalid email, rate limit and anything else', async () => {
    const answer = async (code: string) => {
      auth.signUp.mockResolvedValue({ data: { user: null }, error: { code, message: code } })
      return signUp('a@example.com', 'longsecret', 'X')
    }
    expect(await answer('weak_password')).toBe('weak_password')
    expect(await answer('email_address_invalid')).toBe('invalid_email')
    expect(await answer('over_email_send_rate_limit')).toBe('rate_limited')
    expect(await answer('signup_disabled')).toBe('unknown')
  })

  it('normalizes codes', () => {
    expect(normalizeInviteCode(' ab cd\tef ')).toBe('ABCDEF')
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

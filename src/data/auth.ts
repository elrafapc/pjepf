import { getClient } from './client.ts'

export type AuthUser = { id: string; email: string | null }

export type SignInError = 'invalid_credentials' | 'email_not_confirmed' | 'unknown'

/** Signs in with email and password. Returns null on success or an error code. */
export async function signIn(email: string, password: string): Promise<SignInError | null> {
  const { error } = await getClient().auth.signInWithPassword({ email: email.trim(), password })
  if (!error) return null
  if (error.code === 'invalid_credentials') return 'invalid_credentials'
  if (error.code === 'email_not_confirmed') return 'email_not_confirmed'
  return 'unknown'
}

export type SignUpError = 'invalid_code' | 'email_taken' | 'weak_password' | 'invalid_email' | 'rate_limited' | 'unknown'

/** Codes are stored upper case; spaces typed around or inside them are dropped. */
export function normalizeInviteCode(code: string): string {
  return code.replace(/\s+/g, '').toUpperCase()
}

/**
 * Invite-only sign-up (ADR-048). The code travels in the user metadata; a database trigger
 * refuses the new user when it is missing, unknown or used, and Supabase Auth then answers with
 * a generic "Database error saving new user" (500, unexpected_failure), so that answer means a
 * bad code. With email confirmation on, an email that already has an account comes back as a
 * user without identities and no error (Supabase hides which emails exist).
 */
export async function signUp(email: string, password: string, inviteCode: string): Promise<SignUpError | null> {
  const { data, error } = await getClient().auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: { invite_code: normalizeInviteCode(inviteCode) },
      emailRedirectTo: `${window.location.origin}/login`,
    },
  })
  if (error) {
    switch (error.code) {
      case 'unexpected_failure':
        return 'invalid_code'
      case 'user_already_exists':
      case 'email_exists':
        return 'email_taken'
      case 'weak_password':
        return 'weak_password'
      case 'email_address_invalid':
      case 'validation_failed':
        return 'invalid_email'
      case 'over_email_send_rate_limit':
      case 'over_request_rate_limit':
        return 'rate_limited'
      default:
        return /database error saving new user/i.test(error.message ?? '') ? 'invalid_code' : 'unknown'
    }
  }
  if (data.user && (data.user.identities ?? []).length === 0) return 'email_taken'
  return null
}

export async function signOut(): Promise<void> {
  await getClient().auth.signOut()
}

/**
 * Subscribes to auth changes. The callback fires right away with the current
 * (possibly persisted) session, then on every sign-in/sign-out/refresh.
 * Returns an unsubscribe function.
 */
export function onAuthChange(callback: (user: AuthUser | null) => void): () => void {
  const { data } = getClient().auth.onAuthStateChange((_event, session) => {
    callback(session ? { id: session.user.id, email: session.user.email ?? null } : null)
  })
  return () => data.subscription.unsubscribe()
}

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

export type SignUpError =
  | 'invalid_code'
  | 'email_taken'
  | 'weak_password'
  | 'invalid_email'
  | 'signups_closed'
  | 'email_rate_limited'
  | 'rate_limited'
  | 'unknown'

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
      case 'signup_disabled':
        return 'signups_closed'
      case 'over_email_send_rate_limit':
        return 'email_rate_limited'
      case 'over_request_rate_limit':
        return 'rate_limited'
      default:
        if (/database error saving new user/i.test(error.message ?? '')) return 'invalid_code'
        console.error('Sign-up failed with an unmapped error', error.code, error.message)
        return 'unknown'
    }
  }
  if (data.user && (data.user.identities ?? []).length === 0) return 'email_taken'
  return null
}

// Password reset ---------------------------------------------------------------------------------

/** Where the reset email's link lands. It must be listed in Supabase Auth → URL Configuration. */
export function passwordResetRedirect(): string {
  return `${window.location.origin}/redefinir-senha`
}

export type ResetRequestError = 'rate_limited' | 'unknown'

/**
 * "Esqueci minha senha": Supabase emails a link to /redefinir-senha. It answers the same whether
 * the email has an account or not, so the screen never tells which emails exist.
 */
export async function requestPasswordReset(email: string): Promise<ResetRequestError | null> {
  const { error } = await getClient().auth.resetPasswordForEmail(email.trim(), { redirectTo: passwordResetRedirect() })
  if (!error) return null
  if (error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit') return 'rate_limited'
  console.error('Password reset request failed', error.code, error.message)
  return 'unknown'
}

/**
 * Signs in with the reset link, when the URL carries one. The client does not read sessions from
 * the URL on its own (detectSessionInUrl is off), so the link is read here:
 * - `#access_token=…&refresh_token=…&type=recovery` (the default email template);
 * - `?token_hash=…&type=recovery` (a template that links straight to the app).
 * 'none' = no link in the URL; 'invalid' = an expired, used or broken link.
 */
export async function startPasswordRecovery(hash: string, search: string): Promise<'ok' | 'invalid' | 'none'> {
  const fromHash = new URLSearchParams(hash.replace(/^#/, ''))
  const fromSearch = new URLSearchParams(search)
  if (fromHash.get('error') || fromHash.get('error_code') || fromSearch.get('error')) return 'invalid'
  const accessToken = fromHash.get('access_token')
  const refreshToken = fromHash.get('refresh_token')
  if (accessToken && refreshToken) {
    const { error } = await getClient().auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
    return error ? 'invalid' : 'ok'
  }
  const tokenHash = fromSearch.get('token_hash')
  if (tokenHash) {
    const { error } = await getClient().auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
    return error ? 'invalid' : 'ok'
  }
  return 'none'
}

export type NewPasswordError = 'weak_password' | 'same_password' | 'expired' | 'unknown'

/** Sets the signed-in user's new password (after the reset link signed them in). */
export async function updatePassword(password: string): Promise<NewPasswordError | null> {
  const { error } = await getClient().auth.updateUser({ password })
  if (!error) return null
  switch (error.code) {
    case 'weak_password':
      return 'weak_password'
    case 'same_password':
      return 'same_password'
    case 'session_not_found':
    case 'session_expired':
    case 'reauthentication_needed':
      return 'expired'
    default:
      if (error.name === 'AuthSessionMissingError') return 'expired'
      console.error('Password update failed', error.code, error.message)
      return 'unknown'
  }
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

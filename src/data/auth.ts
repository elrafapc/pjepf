import { getClient } from './client.ts'

export type AuthUser = { id: string; email: string | null }

export type SignInError = 'invalid_credentials' | 'unknown'

/** Signs in with email and password. Returns null on success or an error code. */
export async function signIn(email: string, password: string): Promise<SignInError | null> {
  const { error } = await getClient().auth.signInWithPassword({ email: email.trim(), password })
  if (!error) return null
  return error.code === 'invalid_credentials' ? 'invalid_credentials' : 'unknown'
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

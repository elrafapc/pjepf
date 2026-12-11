// Access periods (T16e, ADR-054): the user's household expiry and the renewal request. The expiry
// itself is enforced by RLS; this only reads it so the screens can say so.
import { getClient } from './client.ts'

export type HouseholdAccess = {
  householdId: string
  /** ISO timestamp; null = no expiry. */
  expiresAt: string | null
}

type Row = { id: string; access_expires_at: string | null }

/** The signed-in user's household and when its access ends; null without a household. */
export async function getAccess(): Promise<HouseholdAccess | null> {
  const { data, error } = await getClient()
    .from('households')
    .select('id, access_expires_at')
    .order('created_at')
    .limit(1)
    .maybeSingle<Row>()
  if (error) throw new Error(`Failed to load the household's access: ${error.message}`)
  return data ? { householdId: data.id, expiresAt: data.access_expires_at } : null
}

/** not_needed = the household has more than 7 days left (or no expiry). */
export type RenewalError = 'not_needed' | 'invalid' | 'unknown'

/** Files a renewal request for the user's household. Asking again while one is pending is fine. */
export async function requestRenewal(message: string): Promise<RenewalError | null> {
  const { error } = await getClient().rpc('request_renewal', { p_message: message.trim() || null })
  if (!error) return null
  const text = error.message ?? ''
  if (text.includes('renewal_not_needed')) return 'not_needed'
  if (text.includes('request_invalid')) return 'invalid'
  console.error('request_renewal failed', error.code, text)
  return 'unknown'
}

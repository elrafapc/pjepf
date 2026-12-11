// What each user dismissed or snoozed (hints, "Pendências") or did once (watched the video). Kept in
// the user's own Auth metadata: it follows the user across devices and the other member of the
// household keeps their own (ADR-051).

import { getClient } from './client.ts'

const KEY = 'dismissed'

export async function getDismissed(): Promise<string[]> {
  const { data, error } = await getClient().auth.getUser()
  if (error) throw new Error(`Failed to load preferences: ${error.message}`)
  const value: unknown = data.user?.user_metadata?.[KEY]
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
}

export async function saveDismissed(ids: readonly string[]): Promise<void> {
  const { error } = await getClient().auth.updateUser({ data: { [KEY]: ids } })
  if (error) throw new Error(`Failed to save preferences: ${error.message}`)
}

// Feedback channel (T16h, ADR-055). Anyone signed in sends, with or without an active household; the
// admin reads and answers through RPCs that refuse everyone else.
import type { FeedbackStatus, FeedbackType } from '../domain/feedback.ts'
import { runningVersion } from './appVersion.ts'
import { getClient } from './client.ts'

export type SendFeedbackError = 'limit' | 'invalid' | 'unknown'

/**
 * Sends a message with the screen it was written on, the app version, the browser and the window
 * size. The author, the household and the date are filled in by the database.
 */
export async function sendFeedback(input: { type: FeedbackType; message: string; route: string }): Promise<SendFeedbackError | null> {
  const { error } = await getClient()
    .from('feedback')
    .insert({
      type: input.type,
      message: input.message.trim(),
      route: input.route.slice(0, 200),
      app_version: runningVersion()?.slice(0, 64) ?? null,
      user_agent: navigator.userAgent.slice(0, 512),
      viewport: `${window.innerWidth}x${window.innerHeight}`,
    })
  if (!error) return null
  if (error.message?.includes('feedback_limit')) return 'limit'
  // A check constraint: empty or too long.
  if (error.code === '23514') return 'invalid'
  console.error('feedback insert failed', error.code, error.message)
  return 'unknown'
}

// Admin ---------------------------------------------------------------------------------------

export type Feedback = {
  id: string
  type: FeedbackType
  message: string
  status: FeedbackStatus
  adminNote: string | null
  /** Masked by the database: "a***@example.com". */
  userEmail: string
  householdName: string | null
  route: string | null
  appVersion: string | null
  userAgent: string | null
  viewport: string | null
  createdAt: string
}

type Row = {
  id: string
  type: FeedbackType
  message: string
  status: FeedbackStatus
  admin_note: string | null
  user_email: string
  household_name: string | null
  route: string | null
  app_version: string | null
  user_agent: string | null
  viewport: string | null
  created_at: string
}

/** Every message, newest first. */
export async function listFeedback(): Promise<Feedback[]> {
  const { data, error } = await getClient().rpc('list_feedback')
  if (error) throw new Error(`Failed to list feedback: ${error.message}`)
  return ((data ?? []) as Row[]).map((row) => ({
    id: row.id,
    type: row.type,
    message: row.message,
    status: row.status,
    adminNote: row.admin_note,
    userEmail: row.user_email,
    householdName: row.household_name,
    route: row.route,
    appVersion: row.app_version,
    userAgent: row.user_agent,
    viewport: row.viewport,
    createdAt: row.created_at,
  }))
}

/** Saves the status and the note together; a blank note clears it. */
export async function updateFeedback(id: string, status: FeedbackStatus, adminNote: string): Promise<void> {
  const { error } = await getClient().rpc('update_feedback', { p_id: id, p_status: status, p_admin_note: adminNote.trim() || null })
  if (error) throw new Error(`Failed to update feedback: ${error.message}`)
}

export async function countNewFeedback(): Promise<number> {
  const { data, error } = await getClient().rpc('count_new_feedback')
  if (error) throw new Error(`Failed to count feedback: ${error.message}`)
  return Number(data ?? 0)
}

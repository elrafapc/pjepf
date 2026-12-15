// The household's members and their invites (T16b, ADR-057). Every call is an RPC on the signed-in
// user's own household; the database refuses anyone else and enforces the limits.
import type { Member, MemberInvite, MemberInviteStatus } from '../domain/members.ts'
import { getClient } from './client.ts'

const REASONS = [
  'not_member',
  'access_expired',
  'invalid_email',
  'member_limit',
  'email_has_account',
  'invite_pending',
  'invite_limit',
  'invite_not_pending',
  'cannot_remove_self',
  'member_not_found',
  'invalid_name',
] as const

export type MemberErrorReason = (typeof REASONS)[number] | 'unknown'

/** Thrown when the database refuses a call or it fails. */
export class MemberError extends Error {
  constructor(
    readonly reason: MemberErrorReason,
    message: string,
  ) {
    super(message)
    this.name = 'MemberError'
  }
}

async function call<Result>(fn: string, args?: Record<string, unknown>): Promise<Result> {
  const { data, error } = await (args ? getClient().rpc(fn, args) : getClient().rpc(fn))
  if (error) {
    const message = error.message ?? 'unknown error'
    throw new MemberError(REASONS.find((reason) => message.includes(reason)) ?? 'unknown', `${fn} failed: ${message}`)
  }
  return data as Result
}

type MemberRow = { user_id: string; name: string; email: string; joined_at: string; is_me: boolean }
type InviteRow = { code: string | null; email: string; created_at: string; status: MemberInviteStatus; is_mine: boolean }

/** Oldest first; empty for a user without a household. */
export async function listMembers(): Promise<Member[]> {
  try {
    const rows = await call<MemberRow[] | null>('list_members')
    return (rows ?? []).map((row) => ({
      userId: row.user_id,
      name: row.name,
      email: row.email,
      joinedAt: row.joined_at,
      isMe: row.is_me,
    }))
  } catch (error) {
    if (error instanceof MemberError && error.reason === 'not_member') return []
    throw error
  }
}

/** Newest first: pending, used and cancelled. */
export async function listMemberInvites(): Promise<MemberInvite[]> {
  const rows = await call<InviteRow[] | null>('list_member_invites')
  return (rows ?? []).map((row) => ({
    code: row.code,
    email: row.email,
    createdAt: row.created_at,
    status: row.status,
    isMine: row.is_mine,
  }))
}

/** Returns the code, which works once and only for this e-mail. */
export function createMemberInvite(email: string): Promise<string> {
  return call<string>('create_member_invite', { p_email: email.trim().toLowerCase() })
}

export async function cancelMemberInvite(code: string): Promise<void> {
  await call('cancel_member_invite', { p_code: code })
}

export async function removeMember(userId: string): Promise<void> {
  await call('remove_member', { p_user_id: userId })
}

/** The signed-in user's own name, shown to the household. */
export async function setDisplayName(name: string): Promise<void> {
  await call('set_display_name', { p_name: name.trim() })
}

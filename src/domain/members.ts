// Household members, their invites and "por <nome>" (T16b, ADR-057). Pure. The database enforces
// the limits; these rules only decide what the screens say.

import { SIGN_UP_URL } from './invites.ts'

/** People per household (max_household_members() in migration 0020). */
export const MAX_MEMBERS = 5

/** Invites of a household waiting to be used at the same time. */
export const MAX_PENDING_INVITES = 10

export const MAX_DISPLAY_NAME = 60

/** An invite nobody used for this long is raised to whoever made it, and at most this often. */
export const INVITE_REMINDER_DAYS = 7

const DAY_MS = 24 * 60 * 60 * 1000

export type Member = {
  userId: string
  /** Display name, else the e-mail's first part. */
  name: string
  /** Whole only for the signed-in user; masked for the others. */
  email: string
  joinedAt: string
  isMe: boolean
}

export type MemberInviteStatus = 'pending' | 'used' | 'cancelled'

export type MemberInvite = {
  /** Null once used or cancelled. */
  code: string | null
  email: string
  createdAt: string
  status: MemberInviteStatus
  /** Made by the signed-in user. */
  isMine: boolean
}

/**
 * "por Ana": who entered a row. Null when the household has a single member, when nobody is
 * recorded, or when that person is no longer a member.
 */
export function authorLabel(members: readonly Member[], createdBy: string | null | undefined): string | null {
  if (members.length < 2 || !createdBy) return null
  const author = members.find((member) => member.userId === createdBy)
  return author ? `por ${author.name}` : null
}

export function pendingInvites(invites: readonly MemberInvite[]): MemberInvite[] {
  return invites.filter((invite) => invite.status === 'pending')
}

/** Whole days since the invite was made. */
export function inviteAgeDays(invite: Pick<MemberInvite, 'createdAt'>, now: Date): number {
  return Math.floor((now.getTime() - new Date(invite.createdAt).getTime()) / DAY_MS)
}

/** The signed-in user's own invites still unused after INVITE_REMINDER_DAYS, oldest first. */
export function overdueInvites(invites: readonly MemberInvite[], now: Date): MemberInvite[] {
  return pendingInvites(invites)
    .filter((invite) => invite.isMine && inviteAgeDays(invite, now) >= INVITE_REMINDER_DAYS)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
}

/** Ready-to-send pt-BR message for someone invited into the household. */
export function memberInviteMessage({ email, code }: { email: string; code: string }): string {
  return [
    'Olá. Quero dividir com você as finanças da casa no PJ&PF.',
    `Crie sua conta em ${SIGN_UP_URL} com o e-mail ${email} e o código de convite ${code}.`,
    'O código vale uma vez e só para este e-mail.',
  ].join(' ')
}

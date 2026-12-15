import { describe, expect, it } from 'vitest'
import { authorLabel, memberInviteMessage, overdueInvites, pendingInvites, type Member, type MemberInvite } from './members.ts'

const ana: Member = { userId: 'u1', name: 'Ana', email: 'ana@example.com', joinedAt: '2026-12-01T10:00:00Z', isMe: true }
const bia: Member = { userId: 'u2', name: 'Bia', email: 'b***@example.com', joinedAt: '2026-12-02T10:00:00Z', isMe: false }

describe('authorLabel', () => {
  it('names the author when the household has more than one member', () => {
    expect(authorLabel([ana, bia], 'u2')).toBe('por Bia')
    expect(authorLabel([ana, bia], 'u1')).toBe('por Ana')
  })

  it('says nothing with a single member, an unknown author or someone who left', () => {
    expect(authorLabel([ana], 'u1')).toBeNull()
    expect(authorLabel([], 'u1')).toBeNull()
    expect(authorLabel([ana, bia], null)).toBeNull()
    expect(authorLabel([ana, bia], undefined)).toBeNull()
    expect(authorLabel([ana, bia], 'gone')).toBeNull()
  })
})

describe('invites', () => {
  const invite = (createdAt: string, extra: Partial<MemberInvite> = {}): MemberInvite => ({
    code: 'ABCD2345EFGH',
    email: 'caio@example.com',
    createdAt,
    status: 'pending',
    isMine: true,
    ...extra,
  })
  const now = new Date('2026-12-14T12:00:00Z')

  it('are overdue after 7 days unused, for whoever made them, oldest first', () => {
    const old = invite('2026-12-01T12:00:00Z')
    const exact = invite('2026-12-07T12:00:00Z')
    const recent = invite('2026-12-07T12:00:01Z')
    const others = invite('2026-12-01T12:00:00Z', { isMine: false })
    const used = invite('2026-12-01T12:00:00Z', { status: 'used', code: null })
    const cancelled = invite('2026-12-01T12:00:00Z', { status: 'cancelled', code: null })
    expect(overdueInvites([recent, exact, others, used, cancelled, old], now)).toEqual([old, exact])
    expect(pendingInvites([recent, others, used, cancelled])).toEqual([recent, others])
  })

  it('come with a ready message: link, e-mail and code', () => {
    const message = memberInviteMessage({ email: 'caio@example.com', code: 'ABCD2345EFGH' })
    expect(message).toContain('https://pjepf.com.br/cadastro')
    expect(message).toContain('caio@example.com')
    expect(message).toContain('ABCD2345EFGH')
  })
})

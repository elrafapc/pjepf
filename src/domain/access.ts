// Access periods (T16e, ADR-054): where a household's access stands, and the periods the admin
// picks from. Pure. The database enforces the expiry (an expired household is read-only); these
// rules only decide what the screens say.

/** Days before the end when "Pendências" offers the renewal (the database allows it from then on). */
export const RENEWAL_WINDOW_DAYS = 7

const DAY_MS = 24 * 60 * 60 * 1000

export type AccessState =
  | { kind: 'unlimited' }
  | { kind: 'active'; daysLeft: number }
  | { kind: 'expiring'; daysLeft: number }
  | { kind: 'expired' }

/**
 * `expiresAt` null = no expiry. Days left are whole days rounded up, so the last hours still read
 * "1 dia"; expiring = within the last RENEWAL_WINDOW_DAYS.
 */
export function accessState(expiresAt: string | null, now: Date): AccessState {
  if (expiresAt === null) return { kind: 'unlimited' }
  const left = new Date(expiresAt).getTime() - now.getTime()
  if (left <= 0) return { kind: 'expired' }
  const daysLeft = Math.ceil(left / DAY_MS)
  return daysLeft <= RENEWAL_WINDOW_DAYS ? { kind: 'expiring', daysLeft } : { kind: 'active', daysLeft }
}

export function isExpired(expiresAt: string | null, now: Date): boolean {
  return accessState(expiresAt, now).kind === 'expired'
}

/** "1 dia", "5 dias". */
export function daysLabel(days: number): string {
  return days === 1 ? '1 dia' : `${days} dias`
}

// Periods (admin) ----------------------------------------------------------------------------------

/** What the admin picks when approving, inviting or changing a household's access. */
export type AccessPeriod = { kind: 'days'; days: number } | { kind: 'until'; date: string } | { kind: 'none' }

export const DEFAULT_PERIOD: AccessPeriod = { kind: 'days', days: 60 }

/** The fixed choices of the period select, in order; "Até uma data" and "Sem prazo" follow them. */
export const PERIOD_DAYS = [30, 60, 90, 365] as const

/** The RPC arguments of a period: days, a date ('YYYY-MM-DD'), or both null for no expiry. */
export function periodArgs(period: AccessPeriod): { p_access_days: number | null; p_access_until: string | null } {
  switch (period.kind) {
    case 'days':
      return { p_access_days: period.days, p_access_until: null }
    case 'until':
      return { p_access_days: null, p_access_until: period.date }
    case 'none':
      return { p_access_days: null, p_access_until: null }
  }
}

/** A period the database accepts: a date must be given and not before `today` ('YYYY-MM-DD'). */
export function isValidPeriod(period: AccessPeriod, today: string): boolean {
  if (period.kind === 'until') return /^\d{4}-\d{2}-\d{2}$/.test(period.date) && period.date >= today
  if (period.kind === 'days') return Number.isInteger(period.days) && period.days >= 1 && period.days <= 3650
  return true
}

/**
 * The expiry a renewal or an extension by days gives: counted from the current expiry when it is
 * still ahead, else from now, so time left is never lost and time already past is never counted.
 */
export function extendedExpiry(current: string | null, days: number, now: Date): Date {
  const base = current === null ? now.getTime() : Math.max(now.getTime(), new Date(current).getTime())
  return new Date(base + days * DAY_MS)
}

/** The local calendar day of `now`, 'YYYY-MM-DD' (what a date input holds). */
export function localDay(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

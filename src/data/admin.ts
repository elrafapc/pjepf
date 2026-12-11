// Sign-up administration (ADR-049): access requests, invite codes and the general code. Every call
// is an RPC; the tables behind them are closed to clients, and the admin RPCs refuse non-admins.
import { DEFAULT_PERIOD, periodArgs, type AccessPeriod } from '../domain/access.ts'
import { getClient } from './client.ts'

type RpcError = { code?: string; message?: string } | null

/** Thrown by every admin call when the database refuses it (not an admin, request already decided, …). */
export class AdminError extends Error {
  constructor(
    readonly reason: string,
    message: string,
  ) {
    super(message)
    this.name = 'AdminError'
  }
}

function fail(what: string, error: NonNullable<RpcError>): never {
  throw new AdminError(error.message ?? 'unknown', `Failed to ${what}: ${error.message ?? 'unknown error'}`)
}

/** Whether the signed-in user is an admin. False when signed out. */
export async function isAdmin(): Promise<boolean> {
  const { data, error } = await getClient().rpc('is_admin')
  if (error) fail('check admin', error)
  return data === true
}

// Access requests (anyone) --------------------------------------------------------------------

export type RequestAccessInput = { name: string; email: string; masterCode: string; message: string }

/** refused = wrong general code or requests closed (the database does not say which). */
export type RequestAccessError = 'refused' | 'invalid' | 'limit' | 'unknown'

export async function requestAccess(input: RequestAccessInput): Promise<RequestAccessError | null> {
  const { error } = await getClient().rpc('request_access', {
    p_name: input.name.trim(),
    p_email: input.email.trim().toLowerCase(),
    p_master_code: input.masterCode,
    p_message: input.message.trim() || null,
  })
  if (!error) return null
  const message = error.message ?? ''
  if (message.includes('request_refused')) return 'refused'
  if (message.includes('request_invalid')) return 'invalid'
  if (message.includes('request_limit')) return 'limit'
  return 'unknown'
}

// Admin ---------------------------------------------------------------------------------------

export type AccessRequestStatus = 'pending' | 'approved' | 'rejected'

/** access = a new person (ADR-049); renewal = a household asking for more time (ADR-054). */
export type AccessRequestType = 'access' | 'renewal'

export type AccessRequest = {
  id: string
  type: AccessRequestType
  name: string
  email: string
  message: string | null
  status: AccessRequestStatus
  createdAt: string
  decidedAt: string | null
  inviteCode: string | null
  /** Renewals only. */
  householdName: string | null
  accessExpiresAt: string | null
}

type RequestRow = {
  id: string
  type: AccessRequestType | null
  name: string
  email: string
  message: string | null
  status: AccessRequestStatus
  created_at: string
  decided_at: string | null
  invite_code: string | null
  household_name: string | null
  access_expires_at: string | null
}

/** Every request, newest first. */
export async function listRequests(): Promise<AccessRequest[]> {
  const { data, error } = await getClient().rpc('list_requests')
  if (error) fail('list requests', error)
  return ((data ?? []) as RequestRow[]).map((row) => ({
    id: row.id,
    type: row.type ?? 'access',
    name: row.name,
    email: row.email,
    message: row.message,
    status: row.status,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    inviteCode: row.invite_code,
    householdName: row.household_name ?? null,
    accessExpiresAt: row.access_expires_at ?? null,
  }))
}

/**
 * Approves a pending request with an access period (default 60 days). An access request returns
 * the new code, bound to the request's email; a renewal moves the household's expiry and returns null.
 */
export async function approveRequest(id: string, period: AccessPeriod = DEFAULT_PERIOD): Promise<string | null> {
  const { data, error } = await getClient().rpc('approve_request', { p_id: id, ...periodArgs(period) })
  if (error) fail('approve the request', error)
  return (data as string | null) ?? null
}

export async function rejectRequest(id: string): Promise<void> {
  const { error } = await getClient().rpc('reject_request', { p_id: id })
  if (error) fail('reject the request', error)
}

/**
 * A code bound to an email; createsHousehold = false lets the person in without a household (they
 * later follow the expiry of the household they join, so the period is ignored).
 */
export async function createInvite(email: string, createsHousehold: boolean, period: AccessPeriod = DEFAULT_PERIOD): Promise<string> {
  const { data, error } = await getClient().rpc('create_invite', {
    p_email: email.trim().toLowerCase(),
    p_creates_household: createsHousehold,
    ...periodArgs(period),
  })
  if (error) fail('create the invite', error)
  return data as string
}

export type InviteCode = {
  code: string
  email: string | null
  createsHousehold: boolean
  createdAt: string
  usedAt: string | null
  revokedAt: string | null
}

type CodeRow = {
  code: string
  email: string | null
  creates_household: boolean
  created_at: string
  used_at: string | null
  revoked_at: string | null
}

/** Every code, newest first. */
export async function listCodes(): Promise<InviteCode[]> {
  const { data, error } = await getClient().rpc('list_codes')
  if (error) fail('list codes', error)
  return ((data ?? []) as CodeRow[]).map((row) => ({
    code: row.code,
    email: row.email,
    createsHousehold: row.creates_household,
    createdAt: row.created_at,
    usedAt: row.used_at,
    revokedAt: row.revoked_at,
  }))
}

/** Only an unused code can be revoked. */
export async function revokeCode(code: string): Promise<void> {
  const { error } = await getClient().rpc('revoke_code', { p_code: code })
  if (error) fail('revoke the code', error)
}

export type SignupSettings = { requestsEnabled: boolean; hasMasterCode: boolean; updatedAt: string | null }

type SettingsRow = { requests_enabled: boolean; has_master_code: boolean; updated_at: string | null }

export async function getSignupSettings(): Promise<SignupSettings> {
  const { data, error } = await getClient().rpc('get_signup_settings')
  if (error) fail('load the sign-up settings', error)
  const row = ((data ?? []) as SettingsRow[])[0]
  return {
    requestsEnabled: row?.requests_enabled ?? false,
    hasMasterCode: row?.has_master_code ?? false,
    updatedAt: row?.updated_at ?? null,
  }
}

/** Only the hash is stored: the code can't be read back, only replaced. */
export async function setMasterCode(code: string): Promise<void> {
  const { error } = await getClient().rpc('set_master_code', { p_code: code })
  if (error) fail('set the general code', error)
}

export async function setRequestsEnabled(enabled: boolean): Promise<void> {
  const { error } = await getClient().rpc('set_requests_enabled', { p_enabled: enabled })
  if (error) fail('change requests', error)
}

// Households (ADR-054) ---------------------------------------------------------------------------

export type HouseholdStatus = 'unlimited' | 'active' | 'expiring' | 'expired'

export type AdminHousehold = {
  id: string
  name: string
  memberEmails: string[]
  createdAt: string
  accessExpiresAt: string | null
  status: HouseholdStatus
}

type HouseholdRow = {
  id: string
  name: string
  member_emails: string[] | null
  created_at: string
  access_expires_at: string | null
  status: HouseholdStatus
}

/** Every household, newest first, with its members' emails and access status. */
export async function listHouseholds(): Promise<AdminHousehold[]> {
  const { data, error } = await getClient().rpc('list_households')
  if (error) fail('list households', error)
  return ((data ?? []) as HouseholdRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    memberEmails: row.member_emails ?? [],
    createdAt: row.created_at,
    accessExpiresAt: row.access_expires_at,
    status: row.status,
  }))
}

/**
 * Changes a household's access: days from max(now, current expiry), until a date, or no expiry.
 * Returns the new expiry (null = none).
 */
export async function extendAccess(householdId: string, period: AccessPeriod): Promise<string | null> {
  const { data, error } = await getClient().rpc('extend_access', { p_household_id: householdId, ...periodArgs(period) })
  if (error) fail('change the access', error)
  return (data as string | null) ?? null
}

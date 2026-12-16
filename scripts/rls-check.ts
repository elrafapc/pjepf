// RLS check (T04, T05, T14b, T09b, T16c, T16d, T16f, T16e, T16h, P-9, T16b, T21): proves a signed-in user outside a household can neither read nor change
// it or any of its finance rows, while members can.
// Run: npm run rls-check   (needs VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and
// SUPABASE_SECRET_KEY in .env.local; migrations already pushed).
//
// Everything it creates is temporary and removed at the end: an "insider" member (positive
// control: policies must let members in), an "outsider" user (must see nothing) and a "neighbor"
// with a household of their own (must not be able to point at the insider's rows). Every user is
// created with an invite code (0012 trigger, ADR-048): the insider's and the neighbor's households
// are the ones the trigger creates; the outsider's code creates none.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL
const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
const secretKey = process.env.SUPABASE_SECRET_KEY

if (!url || !publishableKey || !secretKey) {
  console.error('Missing VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY or SUPABASE_SECRET_KEY in .env.local')
  process.exit(1)
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } }
const admin = createClient(url, secretKey, noSession)

let failures = 0
function check(label: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) {
    failures++
    if (detail !== undefined) console.log('      ', JSON.stringify(detail))
  }
}

type TempUser = { id: string; email: string; password: string }

const inviteCodes: string[] = []

/** A fresh invite code, inserted with the secret key (clients can't touch invite_codes). */
async function createInviteCode(createsHousehold: boolean, extra: Record<string, unknown> = {}): Promise<string> {
  const code = `RLSCHECK${crypto.randomUUID().replaceAll('-', '').toUpperCase()}`
  const { error } = await admin.from('invite_codes').insert({ code, creates_household: createsHousehold, ...extra })
  if (error) throw new Error(`Could not create an invite code: ${error.message}`)
  inviteCodes.push(code)
  return code
}

/** Creates an auth user the way a sign-up does as far as the trigger can see: metadata only. */
async function createAuthUser(role: string, userMetadata: Record<string, unknown>) {
  const email = `rls-check-${role}-${crypto.randomUUID()}@example.com`
  const password = crypto.randomUUID()
  const result = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: userMetadata })
  return { email, password, ...result }
}

async function createTempUser(role: string, createsHousehold: boolean, codeExtra: Record<string, unknown> = {}): Promise<TempUser> {
  const code = await createInviteCode(createsHousehold, codeExtra)
  const { email, password, data, error } = await createAuthUser(role, { invite_code: code })
  if (error || !data.user) throw new Error(`Could not create ${role} user: ${error?.message}`)
  return { id: data.user.id, email, password }
}

async function signInAs(user: TempUser): Promise<SupabaseClient> {
  const client = createClient(url!, publishableKey!, noSession)
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password })
  if (error) throw new Error(`Could not sign in as ${user.email}: ${error.message}`)
  return client
}

/** The households the trigger linked the user to (none, or exactly one). */
async function householdsOf(user: TempUser, created: string[]): Promise<string[]> {
  const { data, error } = await admin.from('household_members').select('household_id').eq('user_id', user.id)
  if (error) throw new Error(`Could not read ${user.email}'s households: ${error.message}`)
  const ids = (data ?? []).map((row) => row.household_id as string)
  created.push(...ids)
  return ids
}

/**
 * T16c (ADR-048): sign-up needs an unused invite code; a household code gives the new user a
 * household of their own with only the seeded defaults; nobody but the secret key sees the codes.
 */
async function checkInviteSignUp(
  insider: TempUser,
  hid: string,
  outsiderHouseholds: string[],
  clients: Record<'insider' | 'outsider' | 'anonymous', SupabaseClient>,
  users: TempUser[],
) {
  // Refused sign-ups: no user may be created without a valid, unused code.
  const used = inviteCodes[0]!
  const attempts: [string, Record<string, unknown>][] = [
    ['without a code', {}],
    ['with an unknown code', { invite_code: 'RLSCHECKUNKNOWN0' }],
    ['with a code already used', { invite_code: used }],
  ]
  for (const [label, metadata] of attempts) {
    const res = await createAuthUser('refused', metadata)
    if (res.data.user) users.push({ id: res.data.user.id, email: res.email, password: res.password })
    check(`sign-up ${label} is refused`, Boolean(res.error) && !res.data.user, res.error?.message)
  }

  // The used code records who used it.
  const code = await admin.from('invite_codes').select('used_by, used_at').eq('code', used).single()
  check('invite code: marked used by the insider', code.data?.used_by === insider.id && Boolean(code.data?.used_at), code)

  // The trigger's household: the insider alone, the seeded defaults and nothing else.
  const members = await admin.from('household_members').select('user_id').eq('household_id', hid)
  check('trigger household: the new user is its only member', members.data?.length === 1, members)
  for (const table of ['accounts', 'transactions', 'recurring_items', 'month_entries', 'debts']) {
    const rows = await admin.from(table).select('id').eq('household_id', hid)
    check(`trigger household: starts with no ${table}`, !rows.error && rows.data?.length === 0, rows)
  }
  check('outsider code: creates no household', outsiderHouseholds.length === 0, outsiderHouseholds)

  // A user created through the trigger sees only their own household.
  const visible = await clients.insider.from('households').select('id')
  check(
    'trigger household: the new user sees only their own household',
    !visible.error && visible.data?.length === 1 && visible.data[0]?.id === hid,
    visible,
  )

  // invite_codes: no client role reads, adds, changes or deletes a code.
  for (const [who, client] of Object.entries(clients)) {
    const read = await client.from('invite_codes').select('*')
    check(`invite_codes: ${who} reads nothing`, Boolean(read.error) || read.data?.length === 0, read)
    const ins = await client.from('invite_codes').insert({ code: `RLSCHECK${crypto.randomUUID().slice(0, 8).toUpperCase()}` })
    check(`invite_codes: ${who} cannot add a code`, Boolean(ins.error), ins)
    const upd = await client.from('invite_codes').update({ used_at: null, used_by: null }).eq('code', used).select('code')
    check(`invite_codes: ${who} cannot reset a code`, Boolean(upd.error) || upd.data?.length === 0, upd)
    const del = await client.from('invite_codes').delete().eq('code', used).select('code')
    check(`invite_codes: ${who} cannot delete a code`, Boolean(del.error) || del.data?.length === 0, del)
  }
  const still = await admin.from('invite_codes').select('used_by').eq('code', used).single()
  check('invite_codes: the used code is unchanged', still.data?.used_by === insider.id, still)
}

const ADMIN_RPCS: [string, Record<string, unknown>][] = [
  ['list_requests', {}],
  ['approve_request', { p_id: crypto.randomUUID() }],
  ['reject_request', { p_id: crypto.randomUUID() }],
  ['create_invite', { p_email: 'rls-check-nobody@example.com', p_creates_household: true }],
  ['list_codes', {}],
  ['revoke_code', { p_code: 'RLSCHECKNOTHING0' }],
  ['get_signup_settings', {}],
  ['set_master_code', { p_code: 'RLSCHECKHIJACK00' }],
  ['set_requests_enabled', { p_enabled: true }],
  ['list_households', {}],
  ['extend_access', { p_household_id: crypto.randomUUID(), p_access_days: 30 }],
  ['list_feedback', {}],
  ['update_feedback', { p_id: crypto.randomUUID(), p_status: 'resolved' }],
  ['count_new_feedback', {}],
]

/**
 * T16d (ADR-049): access requests and the admin RPCs. The real general code and switch are saved
 * first and put back at the end, so a run never changes them. Refused sign-ups are attempted with
 * the admin API exactly like checkInviteSignUp does.
 */
async function checkAccessRequests(
  clients: Record<'insider' | 'outsider' | 'anonymous', SupabaseClient>,
  users: TempUser[],
  householdIds: string[],
) {
  const requestEmails: string[] = []
  const saved = await admin.from('signup_settings').select('master_code_hash, requests_enabled').eq('id', true).single()
  if (saved.error) throw new Error(`Could not read signup_settings: ${saved.error.message}`)
  try {
    // An admin without a household (code with creates_household = false), made admin by the secret key.
    const adminUser = await createTempUser('admin', false)
    users.push(adminUser)
    const made = await admin.from('admins').insert({ user_id: adminUser.id })
    check('admins: the secret key adds an admin (fixture)', !made.error, made)
    const asAdmin = await signInAs(adminUser)
    check('admin: has no household', (await householdsOf(adminUser, householdIds)).length === 0)
    const yes = await asAdmin.rpc('is_admin')
    check('is_admin() is true for the admin', yes.data === true, yes)

    // Nobody else is an admin or can reach the admin RPCs or the tables behind them.
    for (const [who, client] of Object.entries(clients)) {
      const no = await client.rpc('is_admin')
      check(`is_admin() is not true for ${who}`, no.data !== true, no)
      for (const [fn, args] of ADMIN_RPCS) {
        const res = await client.rpc(fn, args)
        check(`${fn}: refused for ${who}`, Boolean(res.error), res)
      }
      for (const table of ['admins', 'signup_settings', 'access_requests']) {
        const read = await client.from(table).select('*')
        check(`${table}: ${who} reads nothing`, Boolean(read.error) || read.data?.length === 0, read)
      }
      const addAdmin = await client.from('admins').insert({ user_id: adminUser.id })
      check(`admins: ${who} cannot add an admin`, Boolean(addAdmin.error), addAdmin)
      const flip = await client.from('signup_settings').update({ requests_enabled: true }).eq('id', true).select('id')
      check(`signup_settings: ${who} cannot change it`, Boolean(flip.error) || flip.data?.length === 0, flip)
      const direct = await client
        .from('access_requests')
        .insert({ name: 'RLS check', email: `rls-check-direct-${crypto.randomUUID()}@example.com` })
      check(`access_requests: ${who} cannot insert directly`, Boolean(direct.error), direct)
    }

    // The admin sets a general code and opens requests.
    const master = `RLSCHECK${crypto.randomUUID().slice(0, 8).toUpperCase()}`
    const setCode = await asAdmin.rpc('set_master_code', { p_code: master })
    check('set_master_code: admin sets the general code', !setCode.error, setCode)
    const hash = await admin.from('signup_settings').select('master_code_hash').eq('id', true).single()
    check('signup_settings: only a hash of the general code is stored', Boolean(hash.data?.master_code_hash) && hash.data?.master_code_hash !== master, hash)

    const ask = (email: string, code: string) =>
      clients.anonymous.rpc('request_access', { p_name: 'RLS check', p_email: email, p_master_code: code, p_message: 'RLS check' })
    const email = `rls-check-request-${crypto.randomUUID()}@example.com`
    requestEmails.push(email)

    const closed = await asAdmin.rpc('set_requests_enabled', { p_enabled: false })
    check('set_requests_enabled: admin closes requests', !closed.error, closed)
    const whileClosed = await ask(email, master)
    const wrong = await ask(email, `${master}X`)
    check('request_access: refused while requests are closed', whileClosed.error?.message === 'request_refused', whileClosed)
    check('request_access: a wrong general code is refused', wrong.error?.message === 'request_refused', wrong)
    check('request_access: closed and wrong-code refusals look the same', whileClosed.error?.message === wrong.error?.message)

    const opened = await asAdmin.rpc('set_requests_enabled', { p_enabled: true })
    check('set_requests_enabled: admin opens requests', !opened.error, opened)
    const ok = await ask(email, master.toLowerCase().replace(/(.{4})/, '$1 '))
    check('request_access: anonymous asks with the general code (any case, spaces ignored)', !ok.error, ok)
    const again = await ask(email, master)
    check('request_access: a second request from the same email is accepted', !again.error, again)
    const rows = await admin.from('access_requests').select('id, status').eq('email', email)
    check('request_access: one pending request per email', rows.data?.length === 1 && rows.data[0]?.status === 'pending', rows)
    const longEmail = `rls-check-long-${crypto.randomUUID()}@example.com`
    requestEmails.push(longEmail)
    const long = await clients.anonymous.rpc('request_access', {
      p_name: 'RLS check',
      p_email: longEmail,
      p_master_code: master,
      p_message: 'x'.repeat(501),
    })
    check('request_access: a message over 500 characters is refused', long.error?.message === 'request_invalid', long)

    // Throttle: at 20 pending requests nobody can add more.
    const pendingNow = await admin.from('access_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending')
    const fillers = Array.from({ length: Math.max(0, 20 - (pendingNow.count ?? 0)) }, () => {
      const filler = `rls-check-filler-${crypto.randomUUID()}@example.com`
      requestEmails.push(filler)
      return { name: 'RLS check', email: filler }
    })
    if (fillers.length > 0) await admin.from('access_requests').insert(fillers)
    const overflow = `rls-check-overflow-${crypto.randomUUID()}@example.com`
    requestEmails.push(overflow)
    const limited = await ask(overflow, master)
    check('request_access: refused at 20 pending requests', limited.error?.message === 'request_limit', limited)
    await admin.from('access_requests').delete().in('email', requestEmails.filter((e) => e.includes('-filler-')))

    // Approve: the code works for that email only.
    const listed = await asAdmin.rpc('list_requests')
    const mine = ((listed.data ?? []) as { id: string; email: string }[]).find((row) => row.email === email)
    check('list_requests: admin sees the request', !listed.error && Boolean(mine), listed.error)
    const approved = await asAdmin.rpc('approve_request', { p_id: mine?.id })
    const approvedCode = approved.data as string | null
    check('approve_request: returns a code', !approved.error && typeof approvedCode === 'string', approved)
    if (approvedCode) inviteCodes.push(approvedCode)
    const twice = await asAdmin.rpc('approve_request', { p_id: mine?.id })
    check('approve_request: a decided request cannot be approved again', Boolean(twice.error), twice)

    const otherEmail = await createAuthUser('wrong-email', { invite_code: approvedCode })
    if (otherEmail.data.user) users.push({ id: otherEmail.data.user.id, email: otherEmail.email, password: otherEmail.password })
    check('approved code: refused for another email', Boolean(otherEmail.error) && !otherEmail.data.user, otherEmail.error?.message)

    const password = crypto.randomUUID()
    const right = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { invite_code: approvedCode } })
    if (right.data.user) {
      const created = { id: right.data.user.id, email, password }
      users.push(created)
      check('approved code: works for the request email and creates a household', (await householdsOf(created, householdIds)).length === 1)
    }
    check('approved code: works for the request email', !right.error && Boolean(right.data.user), right.error?.message)

    // Reject.
    const rejectEmail = `rls-check-reject-${crypto.randomUUID()}@example.com`
    requestEmails.push(rejectEmail)
    await ask(rejectEmail, master)
    const toReject = await admin.from('access_requests').select('id').eq('email', rejectEmail).single()
    const rejected = await asAdmin.rpc('reject_request', { p_id: toReject.data?.id })
    const after = await admin.from('access_requests').select('status').eq('email', rejectEmail).single()
    check('reject_request: admin rejects', !rejected.error && after.data?.status === 'rejected', { rejected, after })

    // create_invite + revoke: a revoked code fails even for its own email.
    const inviteEmail = `rls-check-revoked-${crypto.randomUUID()}@example.com`
    const invite = await asAdmin.rpc('create_invite', { p_email: inviteEmail, p_creates_household: false })
    const inviteCode = invite.data as string | null
    check('create_invite: admin creates an email-bound code', !invite.error && typeof inviteCode === 'string', invite)
    if (inviteCode) inviteCodes.push(inviteCode)
    const codes = await asAdmin.rpc('list_codes')
    const listedCode = ((codes.data ?? []) as { code: string; email: string }[]).find((row) => row.code === inviteCode)
    check('list_codes: admin sees the code with its email', listedCode?.email === inviteEmail, codes.error)
    const revoked = await asAdmin.rpc('revoke_code', { p_code: inviteCode })
    check('revoke_code: admin revokes an unused code', !revoked.error, revoked)
    const revokedSignUp = await admin.auth.admin.createUser({
      email: inviteEmail,
      password: crypto.randomUUID(),
      email_confirm: true,
      user_metadata: { invite_code: inviteCode },
    })
    if (revokedSignUp.data.user) users.push({ id: revokedSignUp.data.user.id, email: inviteEmail, password: '' })
    check('revoked code: refused', Boolean(revokedSignUp.error) && !revokedSignUp.data.user, revokedSignUp.error?.message)
    const usedRevoke = await asAdmin.rpc('revoke_code', { p_code: approvedCode })
    check('revoke_code: a used code cannot be revoked', Boolean(usedRevoke.error), usedRevoke)

    const settings = await asAdmin.rpc('get_signup_settings')
    const row = (settings.data as { requests_enabled: boolean; has_master_code: boolean }[] | null)?.[0]
    check('get_signup_settings: admin reads the switch, never the code', row?.requests_enabled === true && row.has_master_code === true && !('master_code_hash' in (row ?? {})), settings)
  } finally {
    const restore = await admin
      .from('signup_settings')
      .update({ master_code_hash: saved.data.master_code_hash, requests_enabled: saved.data.requests_enabled })
      .eq('id', true)
    if (restore.error) console.error(`Cleanup: could not restore signup_settings: ${restore.error.message}`)
    if (requestEmails.length > 0) {
      const { error } = await admin.from('access_requests').delete().in('email', requestEmails)
      if (error) console.error(`Cleanup: could not delete the access requests: ${error.message}`)
    }
  }
}

// Postgres error codes as PostgREST reports them.
const RLS_DENIED = '42501' // row-level security violation / permission denied
const FK_VIOLATION = '23503'
const UNIQUE_VIOLATION = '23505'
const CHECK_VIOLATION = '23514'

type FinanceTable = {
  table: string
  /** A valid row; variant 1 is the insider's, other variants are fresh rows for denied inserts. */
  row: (variant: number) => Record<string, unknown>
  update: Record<string, unknown>
}

/** T05: every finance table is readable and writable by members only. */
async function checkFinanceTables(
  hid: string,
  asInsider: SupabaseClient,
  asOutsider: SupabaseClient,
  anon: SupabaseClient,
  asNeighbor: SupabaseClient,
  neighborHid: string,
) {
  const id = {
    category: crypto.randomUUID(),
    account: crypto.randomUUID(),
    debt: crypto.randomUUID(),
    item: crypto.randomUUID(),
    transaction: crypto.randomUUID(),
    entry: crypto.randomUUID(),
    group: crypto.randomUUID(),
  }
  const month = (variant: number) => `2026-${String(variant).padStart(2, '0')}-01`
  const own = (variant: number, key: keyof typeof id) => (variant === 1 ? { id: id[key] } : {})

  // In foreign-key order; deleted in reverse.
  const tables: FinanceTable[] = [
    {
      table: 'categories',
      row: (v) => ({ ...own(v, 'category'), household_id: hid, name: `RLS check ${v}` }),
      update: { icon: 'test' },
    },
    {
      table: 'budget_groups',
      row: (v) => ({
        ...own(v, 'group'),
        household_id: hid,
        name: `RLS check ${v}`,
        kind: 'items',
        default_type: 'percent',
        default_value: 100,
      }),
      update: { name: 'RLS check renamed' },
    },
    {
      table: 'accounts',
      row: (v) => ({ ...own(v, 'account'), household_id: hid, type: 'checking', name: `RLS check ${v}` }),
      update: { name: 'RLS check renamed' },
    },
    {
      table: 'debts',
      row: (v) => ({ ...own(v, 'debt'), household_id: hid, name: `RLS check ${v}`, total_cents: 100000, start_month: month(1) }),
      update: { creditor: 'Test creditor' },
    },
    {
      table: 'debt_balances',
      row: (v) => ({ household_id: hid, debt_id: id.debt, month: month(v), balance_cents: 90000 }),
      update: { balance_cents: 80000 },
    },
    {
      table: 'recurring_items',
      row: (v) => ({
        ...own(v, 'item'),
        household_id: hid,
        kind: 'fixed',
        name: `RLS check ${v}`,
        default_amount_cents: 10000,
        start_month: month(1),
        category_id: id.category,
        budget_group_id: id.group,
        debt_id: id.debt,
      }),
      update: { end_month: month(12) },
    },
    {
      table: 'recurring_amounts',
      row: (v) => ({ household_id: hid, recurring_item_id: id.item, from_month: month(v), amount_cents: 12000 }),
      update: { amount_cents: 13000 },
    },
    {
      table: 'transactions',
      row: (v) => ({
        ...own(v, 'transaction'),
        household_id: hid,
        account_id: id.account,
        date: '2026-01-10',
        competence_month: month(1),
        amount_cents: -5000,
        type: 'expense',
        category_id: id.category,
        debt_id: id.debt,
      }),
      update: { month_entry_id: id.entry },
    },
    {
      table: 'month_entries',
      row: (v) => ({
        ...own(v, 'entry'),
        household_id: hid,
        month: month(v),
        recurring_item_id: id.item,
        kind: 'fixed',
        ...(v === 1 ? { transaction_id: id.transaction } : {}),
      }),
      update: { status: 'done' },
    },
    {
      table: 'budget_month_values',
      row: (v) => ({ household_id: hid, month: month(v), budget_group_id: id.group, value_type: 'amount', value: 100000 }),
      update: { value: 120000 },
    },
    {
      table: 'month_settings',
      row: (v) => ({ household_id: hid, month: month(v) }),
      update: { closed_at: '2026-01-31T12:00:00Z' },
    },
  ]

  // A new household starts with the default categories (migration 0004 trigger).
  {
    const defaults = await admin.from('categories').select('name').eq('household_id', hid)
    check('categories: a new household gets the 10 default categories', defaults.data?.length === 10, defaults)
    const unclassified = await admin.from('categories').select('necessity').eq('household_id', hid)
    check(
      'categories: every default category starts unclassified (0021)',
      unclassified.data?.length === 10 && unclassified.data.every((row) => row.necessity === 'unclassified'),
      unclassified,
    )
    const badNecessity = await admin.from('categories').update({ necessity: 'maybe' }).eq('household_id', hid)
    check('categories: an unknown necessity is refused (0021)', badNecessity.error?.code === '23514', badNecessity)
    const groups = await admin.from('budget_groups').select('kind, default_value').eq('household_id', hid)
    const kinds = (groups.data ?? []).map((row) => row.kind as string).sort()
    check(
      'budget_groups: a new household gets the 5 default groups (0006 trigger)',
      JSON.stringify(kinds) === JSON.stringify(['cards', 'daily', 'items', 'items', 'savings']),
      groups,
    )
    check(
      'budget_groups: every seeded group starts at 0% / R$ 0,00 (0014: no envelope, no savings target)',
      (groups.data ?? []).length === 5 && (groups.data ?? []).every((row) => Number(row.default_value) === 0),
      groups,
    )
    const values = await admin.from('budget_month_values').select('id').eq('household_id', hid)
    check('budget_month_values: a new household starts with no month values', values.data?.length === 0, values)
  }

  // Insider creates one row per table (positive control).
  const rowIds = new Map<string, string>()
  for (const t of tables) {
    const ins = await asInsider.from(t.table).insert(t.row(1)).select('id').single()
    check(`${t.table}: insider inserts`, !ins.error, ins)
    if (ins.error) throw new Error(`Cannot continue without a ${t.table} row`)
    rowIds.set(t.table, ins.data.id as string)
  }

  // Every row the household has now (the insider's plus seeded defaults): anything else
  // appearing later was added by someone else.
  const before = new Map<string, Set<string>>()
  for (const t of tables) {
    const rows = await admin.from(t.table).select('id').eq('household_id', hid)
    before.set(t.table, new Set((rows.data ?? []).map((row) => row.id as string)))
  }

  for (const t of tables) {
    const rowId = rowIds.get(t.table)!

    const read = await asInsider.from(t.table).select('id').eq('id', rowId)
    check(`${t.table}: insider reads`, !read.error && read.data?.length === 1, read)
    const upd = await asInsider.from(t.table).update(t.update).eq('id', rowId).select('id')
    check(`${t.table}: insider updates`, !upd.error && upd.data?.length === 1, upd)

    const oRead = await asOutsider.from(t.table).select('*')
    check(`${t.table}: outsider reads nothing`, !oRead.error && oRead.data?.length === 0, oRead)
    const oUpd = await asOutsider.from(t.table).update(t.update).eq('id', rowId).select('id')
    check(`${t.table}: outsider cannot update`, Boolean(oUpd.error) || oUpd.data?.length === 0, oUpd)
    const oDel = await asOutsider.from(t.table).delete().eq('id', rowId).select('id')
    check(`${t.table}: outsider cannot delete`, Boolean(oDel.error) || oDel.data?.length === 0, oDel)
    const oIns = await asOutsider.from(t.table).insert(t.row(2))
    check(`${t.table}: outsider cannot insert`, oIns.error?.code === RLS_DENIED, oIns)

    const aRead = await anon.from(t.table).select('*')
    check(`${t.table}: anonymous reads nothing`, Boolean(aRead.error) || aRead.data?.length === 0, aRead)
    const aIns = await anon.from(t.table).insert(t.row(3))
    check(`${t.table}: anonymous cannot insert`, aIns.error?.code === RLS_DENIED, aIns)
  }

  // A member of another household cannot link its rows to this household's rows. Each attempt
  // references exactly one of the insider's rows (everything else is the neighbor's own or null)
  // and uses a month no insider row uses, so no unique constraint can fire first: the only thing
  // that may stop it is the composite foreign key (or RLS). A unique violation means the check
  // never reached the foreign key, so it fails.
  {
    const NEIGHBOR_MONTH = '2030-01-01'
    const own = await asNeighbor
      .from('accounts')
      .insert({ household_id: neighborHid, type: 'checking', name: 'RLS check neighbor' })
      .select('id')
      .single()
    check('neighbor creates its own account (fixture)', !own.error, own)
    if (own.error) throw new Error('Cannot continue without the neighbor account')
    const neighborAccount = own.data.id as string

    const expense = {
      household_id: neighborHid,
      account_id: neighborAccount,
      date: '2030-01-10',
      competence_month: NEIGHBOR_MONTH,
      amount_cents: -5000,
      type: 'expense',
    }
    const attempts: { label: string; table: string; row: Record<string, unknown> }[] = [
      {
        label: 'category from a recurring item',
        table: 'recurring_items',
        row: {
          household_id: neighborHid,
          kind: 'fixed',
          name: 'RLS check neighbor',
          default_amount_cents: 1000,
          start_month: NEIGHBOR_MONTH,
          category_id: id.category,
        },
      },
      {
        label: 'recurring item from an amount change',
        table: 'recurring_amounts',
        row: { household_id: neighborHid, recurring_item_id: id.item, from_month: NEIGHBOR_MONTH, amount_cents: 1000 },
      },
      {
        label: 'recurring item from a month entry',
        table: 'month_entries',
        row: { household_id: neighborHid, month: NEIGHBOR_MONTH, recurring_item_id: id.item, kind: 'fixed' },
      },
      {
        label: 'transaction from a month entry',
        table: 'month_entries',
        row: {
          household_id: neighborHid,
          month: NEIGHBOR_MONTH,
          kind: 'other_outflow',
          name: 'RLS check neighbor',
          amount_cents: 1000,
          transaction_id: id.transaction,
        },
      },
      {
        label: 'budget group from a recurring item',
        table: 'recurring_items',
        row: {
          household_id: neighborHid,
          kind: 'fixed',
          name: 'RLS check neighbor',
          default_amount_cents: 1000,
          start_month: NEIGHBOR_MONTH,
          budget_group_id: id.group,
        },
      },
      {
        label: 'debt from a recurring item (0008)',
        table: 'recurring_items',
        row: {
          household_id: neighborHid,
          kind: 'fixed',
          name: 'RLS check neighbor',
          default_amount_cents: 1000,
          start_month: NEIGHBOR_MONTH,
          debt_id: id.debt,
        },
      },
      {
        label: 'debt from a one-off (0008)',
        table: 'month_entries',
        row: {
          household_id: neighborHid,
          month: NEIGHBOR_MONTH,
          kind: 'other_outflow',
          name: 'RLS check neighbor',
          amount_cents: 1000,
          debt_id: id.debt,
        },
      },
      {
        label: 'budget group from a one-off',
        table: 'month_entries',
        row: {
          household_id: neighborHid,
          month: NEIGHBOR_MONTH,
          kind: 'other_outflow',
          name: 'RLS check neighbor',
          amount_cents: 1000,
          budget_group_id: id.group,
        },
      },
      {
        label: 'budget group from a month value',
        table: 'budget_month_values',
        row: {
          household_id: neighborHid,
          month: NEIGHBOR_MONTH,
          budget_group_id: id.group,
          value_type: 'percent',
          value: 1000,
        },
      },
      {
        label: 'debt from a debt balance',
        table: 'debt_balances',
        row: { household_id: neighborHid, debt_id: id.debt, month: NEIGHBOR_MONTH, balance_cents: 1000 },
      },
      { label: 'account from a transaction', table: 'transactions', row: { ...expense, account_id: id.account } },
      { label: 'category from a transaction', table: 'transactions', row: { ...expense, category_id: id.category } },
      { label: 'debt from a transaction', table: 'transactions', row: { ...expense, debt_id: id.debt } },
      { label: 'month entry from a transaction', table: 'transactions', row: { ...expense, month_entry_id: id.entry } },
    ]

    for (const attempt of attempts) {
      const ins = await asNeighbor.from(attempt.table).insert(attempt.row)
      const code = ins.error?.code
      check(
        `neighbor cannot use another household's ${attempt.label}` +
          (code === UNIQUE_VIOLATION ? ' (unique violation: the foreign key was never checked)' : ''),
        code === FK_VIOLATION || code === RLS_DENIED,
        ins,
      )
    }

    for (const table of new Set(attempts.map((attempt) => attempt.table))) {
      const rows = await admin.from(table).select('id').eq('household_id', neighborHid)
      check(`${table}: no cross-household rows were saved for the neighbor`, rows.data?.length === 0, rows)
    }
  }

  // Nothing changed behind the insider's back, and the insider can delete.
  for (const t of [...tables].reverse()) {
    const rowId = rowIds.get(t.table)!
    const still = await admin.from(t.table).select('id').eq('id', rowId)
    check(`${t.table}: row survived outsider attempts`, still.data?.length === 1, still)
    const now = await admin.from(t.table).select('id').eq('household_id', hid)
    const added = (now.data ?? []).filter((row) => !before.get(t.table)?.has(row.id as string))
    check(`${t.table}: no rows were added by others`, !now.error && added.length === 0, added)
    const del = await asInsider.from(t.table).delete().eq('id', rowId).select('id')
    check(`${t.table}: insider deletes`, !del.error && del.data?.length === 1, del)
  }
}

/**
 * T09b (ADR-031): the business account ("Conta PJ") is one per household, and its transfers to
 * checking (owner's salary, profit distributions) stay inside the household.
 */
async function checkBusinessAccount(
  hid: string,
  asInsider: SupabaseClient,
  asOutsider: SupabaseClient,
  asNeighbor: SupabaseClient,
  neighborHid: string,
) {
  const MONTH = '2026-02-01'
  const account = (household: string, type: string, name: string) => ({ household_id: household, type, name })
  const business = await asInsider.from('accounts').insert(account(hid, 'business', 'RLS check PJ')).select('id').single()
  check('business account: insider creates one', !business.error, business)
  const checking = await asInsider.from('accounts').insert(account(hid, 'checking', 'RLS check PF')).select('id').single()
  check('business account: insider creates a checking account (fixture)', !checking.error, checking)
  if (business.error || checking.error) throw new Error('Cannot continue without the business fixtures')
  const businessId = business.data.id as string
  const checkingId = checking.data.id as string

  const second = await asInsider.from('accounts').insert(account(hid, 'business', 'RLS check PJ 2'))
  check('business account: a second one in the household is refused', second.error?.code === UNIQUE_VIOLATION, second)

  // "Cartão fora de uso" (0022): in use by default; only the household changes it.
  const card = await asInsider
    .from('accounts')
    .insert({ ...account(hid, 'card', 'RLS check card'), closing_day: 1, due_day: 8 })
    .select('id, in_use')
    .single()
  check('card in use: a new card starts in use (0022)', card.data?.in_use === true, card)
  if (card.error) throw new Error('Cannot continue without the card fixture')
  const cardId = card.data.id as string
  for (const [who, client] of [['outsider', asOutsider], ['neighbor', asNeighbor]] as const) {
    const off = await client.from('accounts').update({ in_use: false }).eq('id', cardId).select('id')
    check(`card in use: ${who} cannot turn a card off`, Boolean(off.error) || off.data?.length === 0, off)
  }
  const off = await asInsider.from('accounts').update({ in_use: false }).eq('id', cardId).select('in_use').single()
  check('card in use: insider turns it off', off.data?.in_use === false, off)

  // A profit distribution: two transfer legs sharing a group, no month entry.
  const group = crypto.randomUUID()
  const leg = (household: string, accountId: string, amount: number, transferGroup = group) => ({
    household_id: household,
    account_id: accountId,
    date: '2026-02-10',
    competence_month: MONTH,
    amount_cents: amount,
    type: 'transfer',
    description: 'Distribuição de lucro',
    transfer_group: transferGroup,
  })
  const legs = await asInsider
    .from('transactions')
    .insert([leg(hid, businessId, -50000), leg(hid, checkingId, 50000)])
    .select('id')
  check('distribution: insider records both legs', !legs.error && legs.data?.length === 2, legs)

  const oAccount = await asOutsider.from('accounts').select('id').eq('id', businessId)
  check('business account: outsider reads nothing', !oAccount.error && oAccount.data?.length === 0, oAccount)
  const oLegs = await asOutsider.from('transactions').select('id').eq('transfer_group', group)
  check('distribution: outsider reads no legs', !oLegs.error && oLegs.data?.length === 0, oLegs)
  const oIns = await asOutsider.from('transactions').insert(leg(hid, businessId, -1, crypto.randomUUID()))
  check('distribution: outsider cannot add a leg', oIns.error?.code === RLS_DENIED, oIns)
  const oUpd = await asOutsider.from('transactions').update({ amount_cents: -1 }).eq('transfer_group', group).select('id')
  check('distribution: outsider cannot change the legs', Boolean(oUpd.error) || oUpd.data?.length === 0, oUpd)
  const oDel = await asOutsider.from('transactions').delete().eq('transfer_group', group).select('id')
  check('distribution: outsider cannot delete the legs', Boolean(oDel.error) || oDel.data?.length === 0, oDel)

  // The neighbor has a Conta PJ of its own (one per household, not one overall) ...
  const nBusiness = await asNeighbor.from('accounts').insert(account(neighborHid, 'business', 'RLS check neighbor PJ')).select('id').single()
  check("business account: the neighbor's household may have its own", !nBusiness.error, nBusiness)
  const nChecking = await asNeighbor.from('accounts').insert(account(neighborHid, 'checking', 'RLS check neighbor PF')).select('id').single()
  check('business account: neighbor creates a checking account (fixture)', !nChecking.error, nChecking)
  if (nBusiness.error || nChecking.error) throw new Error('Cannot continue without the neighbor business fixtures')

  // ... but cannot move money out of, or into, the insider's accounts.
  const crossOut = await asNeighbor
    .from('transactions')
    .insert(leg(neighborHid, businessId, -1000, crypto.randomUUID()))
  check(
    "neighbor cannot record a transfer out of another household's business account",
    crossOut.error?.code === FK_VIOLATION || crossOut.error?.code === RLS_DENIED,
    crossOut,
  )
  const crossGroup = crypto.randomUUID()
  const crossIn = await asNeighbor
    .from('transactions')
    .insert([leg(neighborHid, nBusiness.data.id as string, -1000, crossGroup), leg(neighborHid, checkingId, 1000, crossGroup)])
  check(
    "neighbor cannot distribute into another household's checking account",
    crossIn.error?.code === FK_VIOLATION || crossIn.error?.code === RLS_DENIED,
    crossIn,
  )
  const saved = await admin.from('transactions').select('id').eq('household_id', neighborHid)
  check('distribution: no cross-household legs were saved for the neighbor', saved.data?.length === 0, saved)
  const hijack = await asNeighbor.from('accounts').update({ household_id: neighborHid }).eq('id', businessId).select('id')
  check("neighbor cannot take over another household's business account", Boolean(hijack.error) || hijack.data?.length === 0, hijack)

  // The insider's legs survived and the insider can delete the distribution as a whole.
  const still = await admin.from('transactions').select('amount_cents').eq('transfer_group', group)
  check(
    'distribution: legs survived outsider and neighbor attempts',
    still.data?.length === 2 && still.data.every((row) => Math.abs(Number(row.amount_cents)) === 50000),
    still,
  )
  const del = await asInsider.from('transactions').delete().eq('transfer_group', group).select('id')
  check('distribution: insider deletes both legs', !del.error && del.data?.length === 2, del)
}

/**
 * P-9 (ADR-056): one emergency fund per household, on a savings box only, and the months to cover;
 * nobody outside the household marks a box or changes the months.
 */
async function checkEmergencyFund(
  hid: string,
  asInsider: SupabaseClient,
  asOutsider: SupabaseClient,
  asNeighbor: SupabaseClient,
  neighborHid: string,
) {
  const CHECK_VIOLATION = '23514'
  const box = (household: string, marked: boolean) => ({
    household_id: household,
    type: 'savings',
    name: 'RLS check reserve',
    is_emergency_fund: marked,
  })
  const plain = await asInsider.from('accounts').insert(box(hid, false)).select('id').single()
  check('emergency fund: insider creates a savings box (fixture)', !plain.error, plain)
  if (plain.error) throw new Error('Cannot continue without the savings box fixture')
  const boxId = plain.data.id as string

  for (const [who, client] of [['outsider', asOutsider], ['neighbor', asNeighbor]] as const) {
    const mark = await client.from('accounts').update({ is_emergency_fund: true }).eq('id', boxId).select('id')
    check(`emergency fund: ${who} cannot mark the insider's box`, Boolean(mark.error) || mark.data?.length === 0, mark)
    const months = await client.from('households').update({ emergency_fund_months: 3 }).eq('id', hid).select('id')
    check(`emergency fund: ${who} cannot change the household's months`, Boolean(months.error) || months.data?.length === 0, months)
  }

  const mark = await asInsider.from('accounts').update({ is_emergency_fund: true }).eq('id', boxId).select('id')
  check('emergency fund: insider marks the box', !mark.error && mark.data?.length === 1, mark)
  const second = await asInsider.from('accounts').insert(box(hid, true))
  check('emergency fund: a second one in the household is refused', second.error?.code === UNIQUE_VIOLATION, second)
  const another = await asNeighbor.from('accounts').insert(box(neighborHid, true))
  check("emergency fund: the neighbor's household may have its own", !another.error, another)
  const wrongType = await asInsider
    .from('accounts')
    .update({ is_emergency_fund: true })
    .eq('household_id', hid)
    .eq('type', 'checking')
    .select('id')
  check('emergency fund: only a savings box can be one', wrongType.error?.code === CHECK_VIOLATION, wrongType)

  const months = await asInsider.from('households').update({ emergency_fund_months: 6 }).eq('id', hid).select('emergency_fund_months')
  check('emergency fund: insider picks the months to cover', !months.error && months.data?.[0]?.emergency_fund_months === 6, months)
  const invalid = await asInsider.from('households').update({ emergency_fund_months: 4 }).eq('id', hid)
  check('emergency fund: months other than 3, 6 or 12 are refused', invalid.error?.code === CHECK_VIOLATION, invalid)

  // 0019: follow_suggestion, no_yield and the suggestion last seen.
  for (const [who, client] of [['outsider', asOutsider], ['neighbor', asNeighbor]] as const) {
    const flags = await client.from('accounts').update({ follow_suggestion: true, no_yield: true }).eq('id', boxId).select('id')
    check(`emergency fund: ${who} cannot change the box's flags`, Boolean(flags.error) || flags.data?.length === 0, flags)
    const seen = await client.from('households').update({ last_notified_suggestion: 1 }).eq('id', hid).select('id')
    check(`emergency fund: ${who} cannot change what the household saw`, Boolean(seen.error) || seen.data?.length === 0, seen)
  }
  const flags = await asInsider.from('accounts').update({ follow_suggestion: true, no_yield: true }).eq('id', boxId).select('id')
  check('emergency fund: insider sets both flags', !flags.error && flags.data?.length === 1, flags)
  const seen = await asInsider
    .from('households')
    .update({ last_notified_suggestion: 100_000, last_notified_at: new Date().toISOString(), last_notified_months: 6 })
    .eq('id', hid)
    .select('id')
  check('emergency fund: insider records the suggestion seen', !seen.error && seen.data?.length === 1, seen)
  const following = await asInsider.from('accounts').update({ follow_suggestion: true }).eq('household_id', hid).eq('type', 'checking')
  check('emergency fund: only the reserve follows the suggestion', following.error?.code === CHECK_VIOLATION, following)
}

/**
 * T16f (ADR-050): onboarding. A fresh household starts not set up; finish_onboarding is refused to
 * anyone outside it; "Fazer depois" only flags it; the full set-up writes the plan, the missing
 * accounts and the income items once, keeps an account that already existed, and refuses a second
 * run, so nothing is doubled.
 */
async function checkOnboarding(
  clients: Record<'outsider' | 'anonymous' | 'neighbor', SupabaseClient>,
  users: TempUser[],
  householdIds: string[],
) {
  const founder = await createTempUser('onboarding', true)
  users.push(founder)
  const [hid] = await householdsOf(founder, householdIds)
  if (!hid) throw new Error('The invite trigger did not create the onboarding household')
  const asFounder = await signInAs(founder)

  const flags = async () =>
    (await admin.from('households').select('onboarding_done, onboarding_skipped, income_profile').eq('id', hid).single()).data
  check('onboarding: a new household starts not set up', (await flags())?.onboarding_done === false, await flags())

  const MONTH = '2026-12-01'
  const income = { p_salary_cents: 400000, p_revenue_cents: 1000000, p_costs_cents: 100000, p_withdrawal_cents: 900000 }
  const plan = { fixed: 650000, cards: 100000, daily: 290000, savings: 260000, other: 0 }
  const full = (overrides: Record<string, unknown> = {}) => ({
    p_household_id: hid,
    p_display_name: 'RLS check',
    p_month: MONTH,
    p_profile: 'both',
    ...income,
    p_plan: plan,
    ...overrides,
  })
  const skip = { p_household_id: hid, p_display_name: null, p_month: null, p_profile: null, p_salary_cents: null, p_revenue_cents: null, p_costs_cents: null, p_withdrawal_cents: null, p_plan: null }

  for (const [who, client] of Object.entries(clients)) {
    const res = await client.rpc('finish_onboarding', full())
    check(`finish_onboarding: refused for ${who}`, Boolean(res.error), res)
    const skipped = await client.rpc('finish_onboarding', skip)
    check(`finish_onboarding ("Fazer depois"): refused for ${who}`, Boolean(skipped.error), skipped)
  }
  check('onboarding: nobody outside changed the flags', (await flags())?.onboarding_done === false, await flags())

  // "Fazer depois": done and skipped, nothing else.
  const later = await asFounder.rpc('finish_onboarding', skip)
  check('finish_onboarding ("Fazer depois"): the founder skips', !later.error, later)
  const afterLater = await flags()
  check('onboarding: "Fazer depois" marks done and skipped', afterLater?.onboarding_done === true && afterLater.onboarding_skipped === true, afterLater)

  // A checking account that already exists is kept, not doubled.
  const existing = await asFounder.from('accounts').insert({ household_id: hid, type: 'checking', name: 'RLS check existing' }).select('id').single()
  check('onboarding: founder creates a checking account first (fixture)', !existing.error, existing)

  const wrongSum = await asFounder.rpc('finish_onboarding', full({ p_plan: { ...plan, other: 1 } }))
  check('finish_onboarding: a plan that does not total the income is refused', wrongSum.error?.message === 'onboarding_invalid', wrongSum)

  const done = await asFounder.rpc('finish_onboarding', full())
  check('finish_onboarding: the founder sets the household up', !done.error, done)
  const afterDone = await flags()
  check(
    'onboarding: done, not skipped, profile saved',
    afterDone?.onboarding_done === true && afterDone.onboarding_skipped === false && afterDone.income_profile === 'both',
    afterDone,
  )

  const accounts = await admin.from('accounts').select('id, type').eq('household_id', hid)
  const ofType = (type: string) => (accounts.data ?? []).filter((row) => row.type === type)
  check(
    'onboarding: keeps the existing checking account and adds a Conta PJ',
    ofType('checking').length === 1 && ofType('checking')[0]?.id === existing.data?.id && ofType('business').length === 1,
    accounts,
  )

  const items = async () =>
    (await admin.from('recurring_items').select('kind, name, default_amount_cents, start_month, is_salary, is_owner_salary').eq('household_id', hid)).data ?? []
  const created = await items()
  const has = (kind: string, cents: number, extra: Record<string, unknown> = {}) =>
    created.some(
      (row) =>
        row.kind === kind &&
        Number(row.default_amount_cents) === cents &&
        row.start_month === MONTH &&
        Object.entries(extra).every(([key, value]) => row[key as keyof typeof row] === value),
    )
  check(
    'onboarding: salary, revenue, costs and pró-labore items from the month on',
    created.length === 4 &&
      has('personal_income', 400000, { is_salary: true }) &&
      has('business_revenue', 1000000) &&
      has('business_cost', 100000, { is_owner_salary: false }) &&
      has('business_cost', 900000, { is_owner_salary: true }),
    created,
  )

  const groups = await admin.from('budget_groups').select('kind, name, default_type, default_value').eq('household_id', hid)
  const total = (groups.data ?? []).reduce((sum, row) => sum + Number(row.default_value), 0)
  check(
    'onboarding: the plan is saved as amount defaults totaling the personal income',
    (groups.data ?? []).every((row) => row.default_type === 'amount') && total === 1300000,
    groups,
  )

  const name = await admin.from('household_members').select('display_name').eq('household_id', hid).eq('user_id', founder.id).single()
  check('onboarding: saves the display name', name.data?.display_name === 'RLS check', name)

  // Idempotent: a second run is refused and changes nothing; "Fazer depois" no longer flips it.
  const again = await asFounder.rpc('finish_onboarding', full())
  check('finish_onboarding: a second full set-up is refused', again.error?.message === 'onboarding_already_done', again)
  const laterAgain = await asFounder.rpc('finish_onboarding', skip)
  check('finish_onboarding: "Fazer depois" after the set-up changes nothing', !laterAgain.error && (await flags())?.onboarding_skipped === false, laterAgain)
  const accountsAfter = await admin.from('accounts').select('id').eq('household_id', hid)
  check('onboarding: no account was doubled', accountsAfter.data?.length === 2, accountsAfter)
  check('onboarding: no item was doubled', (await items()).length === 4)
}

/**
 * T16e (ADR-054): access periods. A household code gives the new household its period (60 days by
 * default, none when the code has none); an expired household can still be read by its members,
 * joined ones included, but not written; members can't move their own expiry; a renewal counts from
 * max(now, current expiry); only admins list households and change their access.
 */
async function checkAccessPeriods(
  clients: Record<'outsider' | 'anonymous', SupabaseClient>,
  users: TempUser[],
  householdIds: string[],
) {
  const DAY = 24 * 60 * 60 * 1000
  const near = (value: unknown, expected: number) =>
    typeof value === 'string' && Math.abs(new Date(value).getTime() - expected) < 5 * 60 * 1000
  const expiryOf = async (hid: string) =>
    (await admin.from('households').select('access_expires_at').eq('id', hid).single()).data?.access_expires_at as string | null | undefined
  const setExpiry = async (hid: string, value: string | null) => {
    const { error } = await admin.from('households').update({ access_expires_at: value }).eq('id', hid)
    if (error) throw new Error(`Could not set the expiry (fixture): ${error.message}`)
  }

  // Sign-up: 60 days by default, none for a code without a period.
  const founder = await createTempUser('access', true)
  users.push(founder)
  const [hid] = await householdsOf(founder, householdIds)
  const forever = await createTempUser('forever', true, { access_days: null })
  users.push(forever)
  const [foreverHid] = await householdsOf(forever, householdIds)
  if (!hid || !foreverHid) throw new Error('The invite trigger did not create the access households')
  check('access: a household code gives 60 days by default', near(await expiryOf(hid), Date.now() + 60 * DAY), await expiryOf(hid))
  check('access: a code without a period gives no expiry', (await expiryOf(foreverHid)) === null)

  const asForever = await signInAs(forever)
  const foreverWrite = await asForever
    .from('accounts')
    .insert({ household_id: foreverHid, type: 'checking', name: 'RLS check forever' })
    .select('id')
    .single()
  check('access: a household without expiry writes', !foreverWrite.error, foreverWrite)

  // Active: members write; nobody moves their own expiry.
  const asFounder = await signInAs(founder)
  const own = await asFounder.from('accounts').insert({ household_id: hid, type: 'checking', name: 'RLS check active' }).select('id').single()
  check('access: an active household writes', !own.error, own)
  if (own.error) throw new Error('Cannot continue without the access account')
  const accountId = own.data.id as string
  const selfExtend = await asFounder.from('households').update({ access_expires_at: null }).eq('id', hid).select('id')
  check('access: a member cannot change the expiry', Boolean(selfExtend.error) && near(await expiryOf(hid), Date.now() + 60 * DAY), selfExtend)

  // A member who joined (code without a household) follows the household's expiry.
  const joined = await createTempUser('joined', false)
  users.push(joined)
  const link = await admin.from('household_members').insert({ household_id: hid, user_id: joined.id })
  check('access: the joined member is linked (fixture)', !link.error, link)
  const asJoined = await signInAs(joined)

  // Expired: read yes, write no, for both members.
  await setExpiry(hid, new Date(Date.now() - DAY).toISOString())
  for (const [who, client] of [
    ['founder', asFounder],
    ['joined member', asJoined],
  ] as const) {
    const read = await client.from('accounts').select('id').eq('household_id', hid)
    check(`expired: the ${who} still reads`, !read.error && read.data?.length === 1, read)
    const ins = await client.from('accounts').insert({ household_id: hid, type: 'savings', name: 'RLS check expired' })
    check(`expired: the ${who} cannot insert`, ins.error?.code === RLS_DENIED, ins)
    const cat = await client.from('categories').insert({ household_id: hid, name: `RLS check ${who}` })
    check(`expired: the ${who} cannot add a category`, cat.error?.code === RLS_DENIED, cat)
    const upd = await client.from('accounts').update({ name: 'RLS check changed' }).eq('id', accountId).select('id')
    check(`expired: the ${who} cannot update`, Boolean(upd.error) || upd.data?.length === 0, upd)
    const del = await client.from('accounts').delete().eq('id', accountId).select('id')
    check(`expired: the ${who} cannot delete`, Boolean(del.error) || del.data?.length === 0, del)
    const house = await client.from('households').update({ name: 'RLS check changed' }).eq('id', hid).select('id')
    check(`expired: the ${who} cannot change the household`, Boolean(house.error) || house.data?.length === 0, house)
  }
  const kept = await admin.from('accounts').select('name').eq('id', accountId).single()
  check('expired: the row is unchanged', kept.data?.name === 'RLS check active', kept)
  const skip = { p_household_id: hid, p_display_name: 'RLS check', p_month: null, p_profile: null, p_salary_cents: null, p_revenue_cents: null, p_costs_cents: null, p_withdrawal_cents: null, p_plan: null }
  const onboarding = await asFounder.rpc('finish_onboarding', skip)
  check('expired: finish_onboarding is refused', onboarding.error?.message === 'access_expired', onboarding)
  const emails = await asFounder.rpc('backup_member_emails', { target_household_id: hid })
  check('expired: the export still reads the member emails', !emails.error && emails.data?.length === 2, emails)

  // Renewal requests.
  const notNeeded = await asForever.rpc('request_renewal', { p_message: 'RLS check' })
  check('request_renewal: refused without an expiry', notNeeded.error?.message === 'renewal_not_needed', notNeeded)
  for (const [who, client] of Object.entries(clients)) {
    const res = await client.rpc('request_renewal', { p_message: 'RLS check' })
    check(`request_renewal: refused for ${who}`, Boolean(res.error), res)
  }
  const renew = await asFounder.rpc('request_renewal', { p_message: 'RLS check renewal' })
  check('request_renewal: a member of an expired household asks', !renew.error, renew)
  const again = await asJoined.rpc('request_renewal', { p_message: null })
  check('request_renewal: asking again while one is pending changes nothing', !again.error, again)
  const pendingRenewal = async () =>
    admin.from('access_requests').select('id, type, email').eq('household_id', hid).eq('status', 'pending')
  const filed = await pendingRenewal()
  check(
    'request_renewal: one pending renewal for the household, from the member',
    filed.data?.length === 1 && filed.data[0]?.type === 'renewal' && filed.data[0]?.email === founder.email,
    filed,
  )

  // The admin approves: an expired household counts from now.
  const adminUser = await createTempUser('access-admin', false)
  users.push(adminUser)
  const made = await admin.from('admins').insert({ user_id: adminUser.id })
  check('admins: the secret key adds an admin (fixture)', !made.error, made)
  const asAdmin = await signInAs(adminUser)
  const approved = await asAdmin.rpc('approve_request', { p_id: filed.data?.[0]?.id, p_access_days: 30 })
  check('approve_request: a renewal returns no code', !approved.error && approved.data === null, approved)
  check('renewal: an expired household gets 30 days from now', near(await expiryOf(hid), Date.now() + 30 * DAY), await expiryOf(hid))
  const back = await asJoined.from('accounts').insert({ household_id: hid, type: 'savings', name: 'RLS check renewed' })
  check('renewal: the joined member writes again', !back.error, back)

  // A household still active counts from its current expiry.
  const soon = Date.now() + 3 * DAY
  await setExpiry(hid, new Date(soon).toISOString())
  const renewSoon = await asFounder.rpc('request_renewal', { p_message: null })
  check('request_renewal: a member asks in the last week', !renewSoon.error, renewSoon)
  const second = await pendingRenewal()
  await asAdmin.rpc('approve_request', { p_id: second.data?.[0]?.id, p_access_days: 30 })
  check('renewal: a household still active gets 30 days after its current expiry', near(await expiryOf(hid), soon + 30 * DAY), await expiryOf(hid))

  // Households and extend_access (admin only; the refusals for others are in ADMIN_RPCS).
  const listed = await asAdmin.rpc('list_households')
  const row = ((listed.data ?? []) as { id: string; member_emails: string[]; status: string }[]).find((h) => h.id === hid)
  check('list_households: the admin sees members and status', row?.member_emails.length === 2 && row.status === 'active', listed.error ?? row)
  const until = await asAdmin.rpc('extend_access', { p_household_id: hid, p_access_days: null, p_access_until: '2099-12-31' })
  check(
    'extend_access: until the end of a day in São Paulo',
    !until.error && new Date((await expiryOf(hid)) ?? 0).toISOString() === '2100-01-01T02:59:59.000Z',
    until,
  )
  const past = await asAdmin.rpc('extend_access', { p_household_id: hid, p_access_days: null, p_access_until: '2000-01-01' })
  check('extend_access: a date in the past is refused', past.error?.message === 'invalid_period', past)
  const none = await asAdmin.rpc('extend_access', { p_household_id: hid, p_access_days: null, p_access_until: null })
  check('extend_access: no expiry', !none.error && (await expiryOf(hid)) === null, none)
  const byMember = await asFounder.rpc('extend_access', { p_household_id: hid, p_access_days: 365 })
  check('extend_access: refused for a member of the household', Boolean(byMember.error), byMember)

  // Invites carry the period; a code joining a household carries none.
  const inviteEmail = `rls-check-period-${crypto.randomUUID()}@example.com`
  const invite = await asAdmin.rpc('create_invite', { p_email: inviteEmail, p_creates_household: true, p_access_days: 90 })
  const inviteCode = invite.data as string | null
  if (inviteCode) inviteCodes.push(inviteCode)
  const joinInvite = await asAdmin.rpc('create_invite', { p_email: `rls-check-join-${crypto.randomUUID()}@example.com`, p_creates_household: false })
  if (joinInvite.data) inviteCodes.push(joinInvite.data as string)
  const stored = await admin.from('invite_codes').select('code, access_days').in('code', [inviteCode, joinInvite.data])
  const daysOf = (code: unknown) => stored.data?.find((c) => c.code === code)?.access_days
  check('create_invite: a new household code keeps its period', daysOf(inviteCode) === 90, stored)
  check('create_invite: a code joining a household has no period', joinInvite.data !== null && daysOf(joinInvite.data) === null, stored)
  const signUp = await admin.auth.admin.createUser({
    email: inviteEmail,
    password: crypto.randomUUID(),
    email_confirm: true,
    user_metadata: { invite_code: inviteCode },
  })
  if (signUp.data.user) {
    const created = { id: signUp.data.user.id, email: inviteEmail, password: '' }
    users.push(created)
    const [periodHid] = await householdsOf(created, householdIds)
    check('sign-up: the household gets the code\'s 90 days', Boolean(periodHid) && near(await expiryOf(periodHid!), Date.now() + 90 * DAY))
  } else {
    check('sign-up: the 90-day code works', false, signUp.error?.message)
  }
}

/**
 * T16h (ADR-055): feedback. Anyone signed in sends and reads only their own messages, a member of an
 * expired household and an admin without a household included; nobody changes or deletes one; only
 * admins read them all and set the status and note; length limits and 10 messages a day. The
 * messages go away with their temporary authors. The admin RPCs' refusals are in ADMIN_RPCS.
 */
async function checkFeedback(clients: Record<'outsider' | 'anonymous', SupabaseClient>, users: TempUser[], householdIds: string[]) {
  // `select *` is refused: admin_note is not readable by clients.
  const COLUMNS = 'id, user_id, household_id, type, message, status'
  const row = (message: string, extra: Record<string, unknown> = {}) => ({ type: 'bug', message, route: '/mais', app_version: 'rls-check', ...extra })

  const sender = await createTempUser('feedback', true)
  users.push(sender)
  const [hid] = await householdsOf(sender, householdIds)
  if (!hid) throw new Error('The invite trigger did not create the feedback household')
  const expire = await admin.from('households').update({ access_expires_at: new Date(Date.now() - 60_000).toISOString() }).eq('id', hid)
  check('feedback: the household is expired (fixture)', !expire.error, expire)
  const asSender = await signInAs(sender)

  const sent = await asSender.from('feedback').insert(row('RLS check'))
  check('feedback: a member of an expired household sends', !sent.error, sent)
  const own = await asSender.from('feedback').select(COLUMNS)
  const mine = own.data?.[0]
  check(
    'feedback: the sender reads it, stamped with author, household and status "new"',
    own.data?.length === 1 && mine?.user_id === sender.id && mine.household_id === hid && mine.status === 'new',
    own,
  )
  const note = await asSender.from('feedback').select('admin_note')
  check('feedback: the sender cannot read the admin note', note.error?.code === RLS_DENIED, note)

  // Others.
  const other = await clients.outsider.from('feedback').insert(row('RLS check outsider'))
  check('feedback: a user without a household sends', !other.error, other)
  const otherReads = await clients.outsider.from('feedback').select(COLUMNS)
  check('feedback: another user reads only their own', otherReads.data?.length === 1 && otherReads.data[0]?.household_id === null, otherReads)
  const anonReads = await clients.anonymous.from('feedback').select(COLUMNS)
  check('feedback: anonymous reads nothing', Boolean(anonReads.error) || anonReads.data?.length === 0, anonReads)
  const anonSends = await clients.anonymous.from('feedback').insert(row('RLS check anonymous'))
  check('feedback: anonymous cannot send', anonSends.error?.code === RLS_DENIED, anonSends)

  // What a user can't choose, change or delete.
  for (const [what, extra] of [
    ['as someone else', { user_id: sender.id }],
    ['with a household of their choice', { household_id: hid }],
    ['with a status', { status: 'resolved' }],
    ['with an admin note', { admin_note: 'RLS check' }],
    ['with another date', { created_at: '2020-01-01T00:00:00Z' }],
  ] as const) {
    const forged = await clients.outsider.from('feedback').insert(row('RLS check forged', extra))
    check(`feedback: cannot be sent ${what}`, forged.error?.code === RLS_DENIED, forged)
  }
  const upd = await asSender.from('feedback').update({ message: 'RLS check changed' }).eq('id', mine?.id)
  check('feedback: the sender cannot change it', upd.error?.code === RLS_DENIED, upd)
  const del = await asSender.from('feedback').delete().eq('id', mine?.id)
  check('feedback: the sender cannot delete it', del.error?.code === RLS_DENIED, del)

  // Limits. Refused messages don't count for the day: 1 sent so far, then 2000 characters and 8 more.
  for (const [what, message] of [
    ['an empty message', ''],
    ['a blank message', ' \n '],
    ['2001 characters', 'x'.repeat(2001)],
  ] as const) {
    const bad = await asSender.from('feedback').insert(row(message))
    check(`feedback: ${what} is refused`, bad.error?.code === CHECK_VIOLATION, bad)
  }
  const badType = await asSender.from('feedback').insert(row('RLS check', { type: 'other' }))
  check('feedback: an unknown type is refused', badType.error?.code === CHECK_VIOLATION, badType)
  const longest = await asSender.from('feedback').insert(row('x'.repeat(2000)))
  check('feedback: 2000 characters are accepted', !longest.error, longest)
  const rest = await Promise.all(Array.from({ length: 12 }, (_, i) => asSender.from('feedback').insert(row(`RLS check ${i}`))))
  check(
    'feedback: 10 messages a day, even when sent at once',
    rest.filter((res) => !res.error).length === 8 && rest.every((res) => !res.error || res.error.message === 'feedback_limit'),
    rest.map((res) => res.error?.message ?? 'ok'),
  )

  // The admin, who has no household.
  const adminUser = await createTempUser('feedback-admin', false)
  users.push(adminUser)
  const made = await admin.from('admins').insert({ user_id: adminUser.id })
  check('admins: the secret key adds an admin (fixture)', !made.error, made)
  const asAdmin = await signInAs(adminUser)
  const byAdmin = await asAdmin.from('feedback').insert(row('RLS check admin', { type: 'suggestion' }))
  check('feedback: an admin without a household sends', !byAdmin.error, byAdmin)

  const listed = await asAdmin.rpc('list_feedback')
  const all = (listed.data ?? []) as { id: string; user_email: string; household_name: string | null; status: string; admin_note: string | null; created_at: string }[]
  const target = all.find((item) => item.id === mine?.id)
  check('list_feedback: the admin sees messages from others, with the household', Boolean(target?.household_name), listed.error ?? target)
  check('list_feedback: emails come masked', all.length > 0 && all.every((item) => /^.\*\*\*@[^@]+$/.test(item.user_email)))
  check('list_feedback: newest first', all.every((item, i) => i === 0 || new Date(all[i - 1]!.created_at) >= new Date(item.created_at)))

  const before = await asAdmin.rpc('count_new_feedback')
  const answered = await asAdmin.rpc('update_feedback', { p_id: mine?.id, p_status: 'in_review', p_admin_note: ' RLS check note ' })
  const stored = await admin.from('feedback').select('status, admin_note').eq('id', mine?.id).single()
  check(
    'update_feedback: the admin sets status and note',
    !answered.error && stored.data?.status === 'in_review' && stored.data.admin_note === 'RLS check note',
    { answered, stored },
  )
  const after = await asAdmin.rpc('count_new_feedback')
  check('count_new_feedback: one less once it is in review', Number(before.data) - Number(after.data) === 1, { before, after })
  const badStatus = await asAdmin.rpc('update_feedback', { p_id: mine?.id, p_status: 'other' })
  check('update_feedback: an unknown status is refused', badStatus.error?.code === CHECK_VIOLATION, badStatus)
  const missing = await asAdmin.rpc('update_feedback', { p_id: crypto.randomUUID(), p_status: 'new' })
  check('update_feedback: an unknown message is refused', missing.error?.message === 'feedback_not_found', missing)
}

const MEMBER_RPCS: [string, Record<string, unknown>][] = [
  ['list_members', {}],
  ['list_member_invites', {}],
  ['create_member_invite', { p_email: 'rls-check-nobody@example.com' }],
  ['cancel_member_invite', { p_code: 'RLSCHECKNOTHING0' }],
  ['remove_member', { p_user_id: crypto.randomUUID() }],
  ['set_display_name', { p_name: 'RLS check' }],
]

/**
 * T16b (ADR-057): a member's invite puts the new user in the same household, the member RPCs only
 * reach the caller's household, the limits hold, and created_by can't be chosen or changed.
 */
async function checkMembers(
  clients: Record<'outsider' | 'anonymous', SupabaseClient>,
  asNeighbor: SupabaseClient,
  users: TempUser[],
  householdIds: string[],
) {
  type MemberRow = { user_id: string; name: string; email: string; is_me: boolean }
  type InviteRow = { code: string | null; email: string; status: string; is_mine: boolean }
  const newEmail = (role: string) => `rls-check-${role}-${crypto.randomUUID()}@example.com`
  const signUp = async (email: string, code: string | null): Promise<{ user: TempUser | null; error?: string }> => {
    const password = crypto.randomUUID()
    const res = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { invite_code: code } })
    if (!res.data.user) return { user: null, error: res.error?.message }
    const user = { id: res.data.user.id, email, password }
    users.push(user)
    return { user }
  }

  const owner = await createTempUser('owner', true)
  users.push(owner)
  const [hid] = await householdsOf(owner, householdIds)
  if (!hid) throw new Error('The invite trigger did not create the members household')
  const asOwner = await signInAs(owner)

  for (const [who, client] of Object.entries(clients)) {
    for (const [fn, args] of MEMBER_RPCS) {
      const res = await client.rpc(fn, args)
      check(`${fn}: refused for ${who}`, Boolean(res.error), res)
    }
  }

  // The invite, and the sign-up that uses it.
  const email = newEmail('joiner')
  const invite = await asOwner.rpc('create_member_invite', { p_email: email.toUpperCase() })
  const code = invite.data as string | null
  check('create_member_invite: a member gets a code', !invite.error && typeof code === 'string', invite)
  const again = await asOwner.rpc('create_member_invite', { p_email: email })
  check('create_member_invite: one pending invite per email', again.error?.message === 'invite_pending', again)
  const taken = await asOwner.rpc('create_member_invite', { p_email: owner.email })
  check('create_member_invite: an email with an account is refused', taken.error?.message === 'email_has_account', taken)
  const neighborInvites = await asNeighbor.rpc('list_member_invites')
  check('list_member_invites: another household does not see it', !neighborInvites.error && neighborInvites.data?.length === 0, neighborInvites)
  const neighborCancels = await asNeighbor.rpc('cancel_member_invite', { p_code: code })
  check('cancel_member_invite: another household cannot cancel it', neighborCancels.error?.message === 'invite_not_pending', neighborCancels)

  const wrong = await signUp(newEmail('wrong'), code)
  check('member invite: refused for another email', !wrong.user, wrong.error)
  const joined = await signUp(email, code)
  if (!joined.user) throw new Error(`The invited user could not sign up: ${joined.error}`)
  const joiner = joined.user
  const theirs = await admin.from('household_members').select('household_id').eq('user_id', joiner.id)
  check('member invite: the new user joins that household and no other', theirs.data?.length === 1 && theirs.data[0]?.household_id === hid, theirs)
  const asJoiner = await signInAs(joiner)
  const sees = await asJoiner.from('households').select('id')
  check('joined member: sees the household', sees.data?.length === 1 && sees.data[0]?.id === hid, sees)

  const listed = await asJoiner.rpc('list_members')
  const rows = (listed.data ?? []) as MemberRow[]
  const me = rows.find((row) => row.is_me)
  const other = rows.find((row) => !row.is_me)
  check('list_members: both members, oldest first', rows.length === 2 && rows[0]?.user_id === owner.id, listed)
  check('list_members: own email whole, the other one masked', me?.email === email && /^.\*\*\*@[^@]+$/.test(other?.email ?? ''), rows)
  check('list_members: without a name, the first part of the email', me?.name === email.split('@')[0], rows)
  const named = await asJoiner.rpc('set_display_name', { p_name: ' RLS check name ' })
  const renamed = ((await asOwner.rpc('list_members')).data ?? []) as MemberRow[]
  check('set_display_name: changes only the own name', !named.error && renamed.filter((row) => row.name === 'RLS check name').length === 1 && renamed[1]?.name === 'RLS check name', renamed)
  const neighborMembers = ((await asNeighbor.rpc('list_members')).data ?? []) as MemberRow[]
  check('list_members: another household sees only its own', neighborMembers.length === 1 && !rows.some((row) => row.user_id === neighborMembers[0]?.user_id), neighborMembers)

  // created_by: stamped, not chosen, not changed.
  const account = await asJoiner
    .from('accounts')
    .insert({ household_id: hid, type: 'checking', name: 'RLS check', opening_balance_cents: 0, opening_date: '2026-12-01' })
    .select('id')
    .single()
  const item = await asJoiner
    .from('recurring_items')
    .insert({ household_id: hid, kind: 'fixed', name: 'RLS check', default_amount_cents: 100, start_month: '2026-12-01' })
    .select('id, created_by')
    .single()
  check('created_by: filled on a new recurring item', item.data?.created_by === joiner.id, item)
  const authored: [string, Record<string, unknown>][] = [
    ['transactions', { account_id: account.data?.id, date: '2026-12-02', competence_month: '2026-12-01', amount_cents: -100, type: 'expense' }],
    ['recurring_items', { kind: 'fixed', name: 'RLS check forged', default_amount_cents: 100, start_month: '2026-12-01' }],
    ['recurring_amounts', { recurring_item_id: item.data?.id, from_month: '2027-01-01', amount_cents: 200 }],
    ['month_entries', { recurring_item_id: item.data?.id, month: '2026-12-01', kind: 'fixed', amount_cents: 300 }],
  ]
  for (const [table, values] of authored) {
    const forged = await asJoiner.from(table).insert({ household_id: hid, ...values, created_by: owner.id }).select('id, created_by').single()
    check(`created_by: cannot be forged on a new row of ${table}`, forged.data?.created_by === joiner.id, forged)
    const changed = await asOwner.from(table).update({ created_by: owner.id }).eq('id', forged.data?.id).select('created_by').single()
    check(`created_by: cannot be changed on ${table}`, changed.data?.created_by === joiner.id, changed)
  }
  const upserted = await asOwner
    .from('month_entries')
    .upsert({ household_id: hid, recurring_item_id: item.data?.id, month: '2026-12-01', kind: 'fixed', amount_cents: 400 }, { onConflict: 'recurring_item_id,month' })
    .select('amount_cents, created_by')
    .single()
  check('created_by: an upsert by someone else keeps the author', Number(upserted.data?.amount_cents) === 400 && upserted.data?.created_by === joiner.id, upserted)

  // Limits: 10 pending invites, 5 members.
  const pending = Array.from({ length: 10 }, () => newEmail('pending'))
  const codes: (string | null)[] = []
  for (const address of pending) codes.push((await asOwner.rpc('create_member_invite', { p_email: address })).data as string | null)
  check('create_member_invite: 10 pending are accepted', codes.every((value) => typeof value === 'string'), codes.length)
  const eleventh = await asOwner.rpc('create_member_invite', { p_email: newEmail('pending') })
  check('create_member_invite: the 11th pending is refused', eleventh.error?.message === 'invite_limit', eleventh)
  const cancelled = await asJoiner.rpc('cancel_member_invite', { p_code: codes[9] })
  check('cancel_member_invite: any member cancels', !cancelled.error, cancelled)
  check('member invite: a cancelled code is refused', !(await signUp(pending[9]!, codes[9]!)).user)
  const joinerEmail = newEmail('by-joiner')
  const byJoiner = await asJoiner.rpc('create_member_invite', { p_email: joinerEmail })
  for (let i = 0; i < 3; i++) await signUp(pending[i]!, codes[i]!)
  const full = await admin.from('household_members').select('user_id').eq('household_id', hid)
  check('members: 5 fit (fixture)', full.data?.length === 5, full)
  check('members: the 6th sign-up is refused', !(await signUp(pending[3]!, codes[3]!)).user)
  const overFull = await asOwner.rpc('create_member_invite', { p_email: newEmail('pending') })
  check('create_member_invite: refused with 5 members', overFull.error?.message === 'member_limit', overFull)

  // Removing.
  const self = await asOwner.rpc('remove_member', { p_user_id: owner.id })
  check('remove_member: nobody removes themselves', self.error?.message === 'cannot_remove_self', self)
  const foreign = await asNeighbor.rpc('remove_member', { p_user_id: joiner.id })
  check('remove_member: not from another household', foreign.error?.message === 'member_not_found', foreign)
  const removed = await asOwner.rpc('remove_member', { p_user_id: joiner.id })
  check('remove_member: a member removes another', !removed.error, removed)
  for (const table of ['households', 'transactions', 'recurring_items', 'month_entries']) {
    const left = await asJoiner.from(table).select('id')
    check(`removed member: reads no ${table}`, !left.error && left.data?.length === 0, left)
  }
  const writes = await asJoiner
    .from('recurring_items')
    .insert({ household_id: hid, kind: 'fixed', name: 'RLS check', default_amount_cents: 100, start_month: '2026-12-01' })
  check('removed member: cannot write', writes.error?.code === RLS_DENIED, writes)
  const account2 = await admin.auth.admin.getUserById(joiner.id)
  check('removed member: the account stays', account2.data.user?.id === joiner.id)
  check('removed member: the invite they made no longer works', !(await signUp(joinerEmail, byJoiner.data as string | null)).user)
  const kept = await admin.from('recurring_items').select('created_by').eq('id', item.data?.id).single()
  check('removed member: what they entered stays, with its author', kept.data?.created_by === joiner.id, kept)

  // An expired household: lists, but changes nothing; whoever joins follows its expiry.
  await admin.from('households').update({ access_expires_at: new Date(Date.now() - 60_000).toISOString() }).eq('id', hid)
  const invites = await asOwner.rpc('list_member_invites')
  const inviteRows = (invites.data ?? []) as InviteRow[]
  check('expired household: lists members and invites', ((await asOwner.rpc('list_members')).data ?? []).length === 4 && inviteRows.length > 0, invites)
  check('list_member_invites: the code only while pending', inviteRows.every((row) => (row.code !== null) === (row.status === 'pending')), inviteRows)
  for (const [fn, args] of MEMBER_RPCS.slice(2)) {
    const res = await asOwner.rpc(fn, args)
    check(`expired household: ${fn} is refused`, res.error?.message === 'access_expired', res)
  }
  const late = await signUp(pending[4]!, codes[4]!)
  if (late.user) {
    const asLate = await signInAs(late.user)
    const reads = await asLate.from('recurring_items').select('id')
    const writesLate = await asLate
      .from('recurring_items')
      .insert({ household_id: hid, kind: 'fixed', name: 'RLS check', default_amount_cents: 100, start_month: '2026-12-01' })
    check('joined an expired household: reads, cannot write', (reads.data?.length ?? 0) > 0 && writesLate.error?.code === RLS_DENIED, { reads, writesLate })
    const feedback = await asLate.from('feedback').insert({ type: 'bug', message: 'RLS check', route: '/mais', app_version: 'rls-check' })
    check('joined an expired household: "Enviar sugestão" works', !feedback.error, feedback)
  } else check('joined an expired household', false, late.error)
}

/**
 * T21 (ADR-060): the history import runs with the secret key only, as one transaction. Made-up
 * accounts and amounts in a household of its own: a batch that would move a balance (or reach the
 * cutoff, or was planned on stale balances, or a wrong cutoff) is rolled back with nothing written;
 * a good one keeps every balance; a second one is refused; undo removes it whole. Clients can't
 * call either function nor write import_batches; members read their own batches only.
 */
async function checkHistoryImport(
  clients: Record<'outsider' | 'anonymous', SupabaseClient>,
  users: TempUser[],
  householdIds: string[],
) {
  const importer = await createTempUser('importer', true)
  users.push(importer)
  const [hid] = await householdsOf(importer, householdIds)
  if (!hid) throw new Error('The invite trigger did not create the importer household')
  const asImporter = await signInAs(importer)
  const BATCH = 'history-0000000000aa'
  const BATCH_TABLES = ['accounts', 'month_entries', 'recurring_items', 'transactions', 'account_balance_history']

  const insert = async (table: string, row: Record<string, unknown>) => {
    const res = await admin.from(table).insert(row).select('id').single()
    if (res.error) throw new Error(`History import fixture (${table}): ${res.error.message}`)
    return res.data.id as string
  }
  const checkingId = await insert('accounts', { household_id: hid, type: 'checking', name: 'RLS check PF', opening_balance_cents: 100000 })
  const cardId = await insert('accounts', { household_id: hid, type: 'card', name: 'RLS check card', closing_day: 25, due_day: 5 })
  const fundId = await insert('accounts', { household_id: hid, type: 'savings', name: 'RLS check reserve', is_emergency_fund: true, opening_balance_cents: 50000 })
  // The household's first month with data: dez/2026.
  await insert('transactions', { household_id: hid, account_id: checkingId, date: '2026-12-02', competence_month: '2026-12-01', amount_cents: -1000, type: 'expense' })

  const balances = async () => {
    const accounts = await admin.from('accounts').select('id, opening_balance_cents').eq('household_id', hid)
    const txs = await admin.from('transactions').select('account_id, amount_cents').eq('household_id', hid)
    const out: Record<string, number> = {}
    for (const a of accounts.data ?? []) out[a.id as string] = Number(a.opening_balance_cents)
    for (const t of txs.data ?? []) out[t.account_id as string] = (out[t.account_id as string] ?? 0) + Number(t.amount_cents)
    return out
  }
  const batchRows = async () => {
    let total = 0
    for (const table of BATCH_TABLES) {
      const { count } = await admin.from(table).select('household_id', { count: 'exact', head: true }).eq('household_id', hid).eq('import_batch', BATCH)
      total += count ?? 0
    }
    const batches = await admin.from('import_batches').select('id').eq('household_id', hid)
    return total + (batches.data?.length ?? 0)
  }
  const before = await balances()
  // jsonb and unordered selects don't keep key order: compare entry by entry.
  const sameEntries = (a: Record<string, number> | undefined, b: Record<string, number>) =>
    Object.keys(a ?? {}).length === Object.keys(b).length && Object.entries(b).every(([key, value]) => a?.[key] === value)
  const payload = (extra: Record<string, unknown> = {}) => ({
    household_id: hid,
    batch_id: BATCH,
    source_hash: 'rls-check',
    cutoff: '2026-12-01',
    expected_balances: before,
    new_accounts: [
      { ref: 'new:card:1', type: 'card', name: 'RLS check old card', color: 'gray', closing_day: 25, due_day: 5, in_use: false, is_emergency_fund: false },
    ],
    checking: checkingId,
    emergency_fund: fundId,
    entries: [{ month: '2026-10-01', kind: 'fixed', name: 'RLS check fixed', amount_cents: 5000 }],
    owner_salary: {
      name: 'Pró-labore',
      start_month: '2026-10-01',
      end_month: '2026-11-01',
      months: [
        { month: '2026-10-01', amount_cents: 1000 },
        { month: '2026-11-01', amount_cents: 0 },
      ],
    },
    statements: [
      { card: cardId, invoice_month: '2026-11-01', amount_cents: 3000, closing_date: '2026-10-25', due_date: '2026-11-05', description: 'Fatura RLS nov' },
      { card: 'new:card:1', invoice_month: '2026-10-01', amount_cents: 2000, closing_date: '2026-09-25', due_date: '2026-10-05', description: 'Fatura RLS out' },
    ],
    balances: [
      { month: '2026-10-01', balance_cents: 0 },
      { month: '2026-11-01', balance_cents: 40000 },
    ],
    opening_deltas: { [checkingId]: 5000 },
    ...extra,
  })

  // Clients can't call either function.
  for (const [who, client] of [['member', asImporter], ['outsider', clients.outsider], ['anonymous', clients.anonymous]] as const) {
    const imp = await client.rpc('import_history_batch', { payload: payload() })
    check(`history import: ${who} cannot call import_history_batch`, Boolean(imp.error), imp)
    const undo = await client.rpc('undo_history_batch', { p_household: hid, p_batch: BATCH })
    check(`history import: ${who} cannot call undo_history_batch`, Boolean(undo.error), undo)
  }
  check('history import: client calls wrote nothing', (await batchRows()) === 0)

  // Refused batches roll back whole: nothing written, nothing changed.
  const refusals: [string, Record<string, unknown>, string][] = [
    ['a batch that would move a balance (opening change one cent off)', { opening_deltas: { [checkingId]: 5001 } }, 'balance_changed'],
    ['a line in the cutoff month', { entries: [{ month: '2026-12-01', kind: 'fixed', name: 'RLS check late', amount_cents: 1 }] }, 'not_before_cutoff'],
    ['a plan built on other balances', { expected_balances: { ...before, [checkingId]: 1 } }, 'balances_changed_since_plan'],
    ['another cutoff', { cutoff: '2026-11-01' }, 'cutoff_changed'],
    ['a statement on a card of another type', { statements: [{ card: fundId, invoice_month: '2026-11-01', amount_cents: 1, closing_date: '2026-10-25', due_date: '2026-11-05', description: 'x' }] }, 'unknown_account'],
  ]
  for (const [label, extra, code] of refusals) {
    const res = await admin.rpc('import_history_batch', { payload: payload(extra) })
    check(`history import: ${label} is refused (${code})`, Boolean(res.error?.message.includes(code)), res.error ?? res.data)
    check(`history import: ${label} wrote nothing`, (await batchRows()) === 0)
  }
  const unchanged = await balances()
  check('history import: refused batches left every balance and account as it was', sameEntries(unchanged, before), {
    before,
    unchanged,
  })

  // A good batch: written, every balance identical, statements paid, months open.
  const ok = await admin.rpc('import_history_batch', { payload: payload() })
  check('history import: a balanced batch is written', !ok.error, ok.error)
  const result = ok.data as { counts?: Record<string, number>; start_month?: string } | null
  check(
    'history import: rows written per table',
    sameEntries(result?.counts, { accounts: 1, month_entries: 3, recurring_items: 1, transactions: 6, account_balance_history: 2 }),
    result?.counts,
  )
  const afterImport = await balances()
  const same = Object.entries(before).every(([id, cents]) => afterImport[id] === cents)
  const newCard = await admin.from('accounts').select('id, in_use').eq('household_id', hid).eq('import_batch', BATCH).single()
  check('history import: every existing account keeps its balance', same, { before, afterImport })
  check('history import: the created card is at zero and out of use', newCard.data?.in_use === false && afterImport[newCard.data.id as string] === 0, newCard)
  const salary = await admin.from('recurring_items').select('end_month, is_owner_salary').eq('household_id', hid).eq('import_batch', BATCH).single()
  check('history import: the owner salary item ends before the cutoff', salary.data?.end_month === '2026-11-01' && salary.data.is_owner_salary === true, salary)
  const closed = await admin.from('month_settings').select('id').eq('household_id', hid).not('closed_at', 'is', null)
  check('history import: no month was closed', closed.data?.length === 0, closed)
  check('history import: the first month with data moved to the oldest imported row', result?.start_month === '2026-09-01', result)

  // Who reads and writes the batch tables.
  const mine = await asImporter.from('import_batches').select('id')
  check('import_batches: a member reads the household batch', !mine.error && mine.data?.length === 1, mine)
  const history = await asImporter.from('account_balance_history').select('balance_cents').order('month')
  check(
    'account_balance_history: a member reads the balances, zero included',
    !history.error && JSON.stringify(history.data?.map((r) => Number(r.balance_cents))) === JSON.stringify([0, 40000]),
    history,
  )
  for (const [who, client] of [['outsider', clients.outsider], ['anonymous', clients.anonymous]] as const) {
    const read = await client.from('import_batches').select('id')
    check(`import_batches: ${who} reads nothing`, Boolean(read.error) || read.data?.length === 0, read)
    const bal = await client.from('account_balance_history').select('id')
    check(`account_balance_history: ${who} reads nothing`, Boolean(bal.error) || bal.data?.length === 0, bal)
    const add = await client.from('account_balance_history').insert({ household_id: hid, account_id: fundId, month: '2023-01-01', balance_cents: 1 })
    check(`account_balance_history: ${who} cannot add a balance`, Boolean(add.error), add)
  }
  for (const [who, client] of [['member', asImporter], ['outsider', clients.outsider], ['anonymous', clients.anonymous]] as const) {
    const ins = await client.from('import_batches').insert({ household_id: hid, id: 'history-0000000000bb', source_hash: 'x', cutoff: '2026-12-01', counts: {}, opening_deltas: {}, balances_before: {} })
    check(`import_batches: ${who} cannot add a batch`, Boolean(ins.error), ins)
    const upd = await client.from('import_batches').update({ opening_deltas: {} }).eq('household_id', hid).select('id')
    check(`import_batches: ${who} cannot change a batch`, Boolean(upd.error) || upd.data?.length === 0, upd)
    const del = await client.from('import_batches').delete().eq('household_id', hid).select('id')
    check(`import_batches: ${who} cannot delete a batch`, Boolean(del.error) || del.data?.length === 0, del)
  }

  // A second import is refused; undo removes the batch whole and keeps every balance.
  const again = await admin.rpc('import_history_batch', { payload: { ...payload(), batch_id: 'history-0000000000cc', expected_balances: afterImport } })
  check('history import: a second batch is refused (earlier_batch)', Boolean(again.error?.message.includes('earlier_batch')), again.error ?? again.data)
  const undo = await admin.rpc('undo_history_batch', { p_household: hid, p_batch: BATCH })
  check('history import: undo removes the batch', !undo.error, undo.error)
  check('history import: nothing of the batch is left (the created card included)', (await batchRows()) === 0)
  const afterUndo = await balances()
  check('history import: after undo every account is back as before', sameEntries(afterUndo, before), { before, afterUndo })
}

async function run() {
  const users: TempUser[] = []
  const householdIds: string[] = []
  try {
    // The insider is created first, so its code is inviteCodes[0] (reused by the "already used" check).
    const insider = await createTempUser('insider', true)
    users.push(insider)
    const outsider = await createTempUser('outsider', false)
    users.push(outsider)

    const neighbor = await createTempUser('neighbor', true)
    users.push(neighbor)

    const [hid] = await householdsOf(insider, householdIds)
    const [neighborHid] = await householdsOf(neighbor, householdIds)
    const outsiderHouseholds = await householdsOf(outsider, householdIds)
    if (!hid || !neighborHid) throw new Error('The invite trigger did not create the households')
    const original = await admin.from('households').select('name').eq('id', hid).single()
    const householdName = original.data?.name as string

    // Positive control: a member can see the household.
    const asInsider = await signInAs(insider)
    {
      const h = await asInsider.from('households').select('id').eq('id', hid)
      check('insider reads its household', !h.error && h.data?.length === 1, h)
      const m = await asInsider.from('household_members').select('user_id').eq('household_id', hid)
      check('insider reads its household members', !m.error && m.data?.length === 1, m)
      const r = await asInsider.rpc('is_member', { target_household_id: hid })
      check('is_member() is true for insider', r.data === true, r)
      const join = await asInsider.from('household_members').insert({ household_id: hid, user_id: outsider.id })
      check('insider cannot add members', Boolean(join.error), join)
      const emails = await asInsider.rpc('backup_member_emails', { target_household_id: hid })
      check('insider reads its members\' emails for the backup', !emails.error && emails.data?.length === 1, emails)
    }

    // Outsider: signed in, but not a member.
    const asOutsider = await signInAs(outsider)
    {
      const h = await asOutsider.from('households').select('*')
      check('outsider reads no households', !h.error && h.data?.length === 0, h)
      const m = await asOutsider.from('household_members').select('*')
      check('outsider reads no household members', !m.error && m.data?.length === 0, m)
      const r = await asOutsider.rpc('is_member', { target_household_id: hid })
      check('is_member() is false for outsider', r.data === false, r)
      const emails = await asOutsider.rpc('backup_member_emails', { target_household_id: hid })
      check('outsider gets no member emails', !emails.error && emails.data?.length === 0, emails)

      const upd = await asOutsider.from('households').update({ name: 'hacked' }).eq('id', hid).select()
      check('outsider cannot update the household', Boolean(upd.error) || upd.data?.length === 0, upd)
      const del = await asOutsider.from('households').delete().eq('id', hid).select()
      check('outsider cannot delete the household', Boolean(del.error) || del.data?.length === 0, del)
      const ins = await asOutsider.from('households').insert({ name: 'intruder' })
      check('outsider cannot create a household', Boolean(ins.error), ins)

      const join = await asOutsider.from('household_members').insert({ household_id: hid, user_id: outsider.id })
      check('outsider cannot join the household', Boolean(join.error), join)
      const updM = await asOutsider
        .from('household_members')
        .update({ user_id: outsider.id })
        .eq('household_id', hid)
        .select()
      check('outsider cannot change memberships', Boolean(updM.error) || updM.data?.length === 0, updM)
      const delM = await asOutsider.from('household_members').delete().eq('household_id', hid).select()
      check('outsider cannot remove members', Boolean(delM.error) || delM.data?.length === 0, delM)
    }

    // Anonymous (publishable key, no session).
    const anon = createClient(url!, publishableKey!, noSession)
    {
      const h = await anon.from('households').select('*')
      check('anonymous reads no households', Boolean(h.error) || h.data?.length === 0, h)
      const m = await anon.from('household_members').select('*')
      check('anonymous reads no household members', Boolean(m.error) || m.data?.length === 0, m)
    }

    await checkInviteSignUp(insider, hid, outsiderHouseholds, { insider: asInsider, outsider: asOutsider, anonymous: anon }, users)
    await checkAccessRequests({ insider: asInsider, outsider: asOutsider, anonymous: anon }, users, householdIds)

    const asNeighbor = await signInAs(neighbor)
    await checkFinanceTables(hid, asInsider, asOutsider, anon, asNeighbor, neighborHid)
    await checkBusinessAccount(hid, asInsider, asOutsider, asNeighbor, neighborHid)
    await checkEmergencyFund(hid, asInsider, asOutsider, asNeighbor, neighborHid)
    await checkOnboarding({ outsider: asOutsider, anonymous: anon, neighbor: asNeighbor }, users, householdIds)
    await checkAccessPeriods({ outsider: asOutsider, anonymous: anon }, users, householdIds)
    await checkFeedback({ outsider: asOutsider, anonymous: anon }, users, householdIds)
    await checkMembers({ outsider: asOutsider, anonymous: anon }, asNeighbor, users, householdIds)
    await checkHistoryImport({ outsider: asOutsider, anonymous: anon }, users, householdIds)

    // Nothing actually changed.
    const after = await admin.from('households').select('name').eq('id', hid).single()
    check('household is unchanged', after.data?.name === householdName, after)
    const members = await admin.from('household_members').select('user_id').eq('household_id', hid)
    check(
      'membership is unchanged',
      members.data?.length === 1 && members.data[0]?.user_id === insider.id,
      members,
    )
  } finally {
    for (const householdId of householdIds) {
      const { error } = await admin.from('households').delete().eq('id', householdId)
      if (error) console.error(`Cleanup: could not delete household ${householdId}: ${error.message}`)
    }
    for (const user of users) {
      const { error } = await admin.auth.admin.deleteUser(user.id)
      if (error) console.error(`Cleanup: could not delete user ${user.email}: ${error.message}`)
    }
    if (inviteCodes.length > 0) {
      const { error } = await admin.from('invite_codes').delete().in('code', inviteCodes)
      if (error) console.error(`Cleanup: could not delete the invite codes: ${error.message}`)
    }
  }
}

try {
  await run()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}

if (failures > 0) {
  console.error(`\n${failures} RLS check(s) failed`)
  process.exit(1)
}
console.log('\nAll RLS checks passed')

// RLS check (T04): proves a signed-in user outside a household can neither read nor change it.
// Run: npm run rls-check   (needs VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and
// SUPABASE_SECRET_KEY in .env.local; migrations already pushed).
//
// Everything it creates is temporary and removed at the end: a household, an "insider" member
// (positive control: policies must let members in) and an "outsider" user (must see nothing).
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

async function createTempUser(role: string): Promise<TempUser> {
  const email = `rls-check-${role}-${crypto.randomUUID()}@example.com`
  const password = crypto.randomUUID()
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error || !data.user) throw new Error(`Could not create ${role} user: ${error?.message}`)
  return { id: data.user.id, email, password }
}

async function signInAs(user: TempUser): Promise<SupabaseClient> {
  const client = createClient(url!, publishableKey!, noSession)
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password })
  if (error) throw new Error(`Could not sign in as ${user.email}: ${error.message}`)
  return client
}

async function run() {
  const users: TempUser[] = []
  let householdId: string | undefined
  try {
    const insider = await createTempUser('insider')
    users.push(insider)
    const outsider = await createTempUser('outsider')
    users.push(outsider)

    const created = await admin
      .from('households')
      .insert({ name: 'RLS check (temporary)' })
      .select('id')
      .single()
    if (created.error) throw new Error(`Could not create household: ${created.error.message}`)
    householdId = created.data.id as string
    const hid = householdId

    const linked = await admin.from('household_members').insert({ household_id: hid, user_id: insider.id })
    if (linked.error) throw new Error(`Could not link insider: ${linked.error.message}`)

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

    // Nothing actually changed.
    const after = await admin.from('households').select('name').eq('id', hid).single()
    check('household is unchanged', after.data?.name === 'RLS check (temporary)', after)
    const members = await admin.from('household_members').select('user_id').eq('household_id', hid)
    check(
      'membership is unchanged',
      members.data?.length === 1 && members.data[0]?.user_id === insider.id,
      members,
    )
  } finally {
    if (householdId) {
      const { error } = await admin.from('households').delete().eq('id', householdId)
      if (error) console.error(`Cleanup: could not delete household ${householdId}: ${error.message}`)
    }
    for (const user of users) {
      const { error } = await admin.auth.admin.deleteUser(user.id)
      if (error) console.error(`Cleanup: could not delete user ${user.email}: ${error.message}`)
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

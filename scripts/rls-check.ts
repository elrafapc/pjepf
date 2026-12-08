// RLS check (T04, T05): proves a signed-in user outside a household can neither read nor change
// it or any of its finance rows, while members can.
// Run: npm run rls-check   (needs VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and
// SUPABASE_SECRET_KEY in .env.local; migrations already pushed).
//
// Everything it creates is temporary and removed at the end: a household, an "insider" member
// (positive control: policies must let members in), an "outsider" user (must see nothing) and a
// "neighbor" with a household of their own (must not be able to point at the insider's rows).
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

async function createHousehold(name: string, member: TempUser, created: string[]): Promise<string> {
  const h = await admin.from('households').insert({ name }).select('id').single()
  if (h.error) throw new Error(`Could not create household: ${h.error.message}`)
  const id = h.data.id as string
  created.push(id)
  const linked = await admin.from('household_members').insert({ household_id: id, user_id: member.id })
  if (linked.error) throw new Error(`Could not link ${member.email}: ${linked.error.message}`)
  return id
}

// Postgres error codes as PostgREST reports them.
const RLS_DENIED = '42501' // row-level security violation / permission denied
const FK_VIOLATION = '23503'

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
      table: 'accounts',
      row: (v) => ({ ...own(v, 'account'), household_id: hid, type: 'checking', name: `RLS check ${v}` }),
      update: { name: 'RLS check renamed' },
    },
    {
      table: 'debts',
      row: (v) => ({ ...own(v, 'debt'), household_id: hid, name: `RLS check ${v}`, total_cents: 100000 }),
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
      table: 'budget_percentages',
      row: (v) => ({ household_id: hid, month: v === 1 ? null : month(v), budget_group: 'fixed', percent: 28 }),
      update: { percent: 30 },
    },
    {
      table: 'month_settings',
      row: (v) => ({ household_id: hid, month: month(v) }),
      update: { no_tithe: true },
    },
  ]

  // Insider creates one row per table (positive control).
  const rowIds = new Map<string, string>()
  for (const t of tables) {
    const ins = await asInsider.from(t.table).insert(t.row(1)).select('id').single()
    check(`${t.table}: insider inserts`, !ins.error, ins)
    if (ins.error) throw new Error(`Cannot continue without a ${t.table} row`)
    rowIds.set(t.table, ins.data.id as string)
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

  // A member of another household cannot link its rows to this household's rows.
  {
    const tx = await asNeighbor.from('transactions').insert({
      household_id: neighborHid,
      account_id: id.account,
      date: '2026-01-10',
      competence_month: month(1),
      amount_cents: -5000,
      type: 'expense',
    })
    check("neighbor cannot use another household's account", tx.error?.code === FK_VIOLATION, tx)
    const entry = await asNeighbor.from('month_entries').insert({
      household_id: neighborHid,
      month: month(1),
      recurring_item_id: id.item,
      kind: 'fixed',
    })
    check("neighbor cannot use another household's recurring item", entry.error?.code === FK_VIOLATION, entry)
  }

  // Nothing changed behind the insider's back, and the insider can delete.
  for (const t of [...tables].reverse()) {
    const rowId = rowIds.get(t.table)!
    const still = await admin.from(t.table).select('id').eq('id', rowId)
    check(`${t.table}: row survived outsider attempts`, still.data?.length === 1, still)
    const extra = await admin.from(t.table).select('id').eq('household_id', hid).neq('id', rowId)
    check(`${t.table}: no rows were added by others`, extra.data?.length === 0, extra)
    const del = await asInsider.from(t.table).delete().eq('id', rowId).select('id')
    check(`${t.table}: insider deletes`, !del.error && del.data?.length === 1, del)
  }
}

async function run() {
  const users: TempUser[] = []
  const householdIds: string[] = []
  try {
    const insider = await createTempUser('insider')
    users.push(insider)
    const outsider = await createTempUser('outsider')
    users.push(outsider)

    const neighbor = await createTempUser('neighbor')
    users.push(neighbor)

    const hid = await createHousehold('RLS check (temporary)', insider, householdIds)
    const neighborHid = await createHousehold('RLS check neighbor (temporary)', neighbor, householdIds)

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

    await checkFinanceTables(hid, asInsider, asOutsider, anon, await signInAs(neighbor), neighborHid)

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
    for (const householdId of householdIds) {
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

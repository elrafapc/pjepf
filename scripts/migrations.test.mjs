// Migration 0014 (zeroed budget defaults) must only change how new households are seeded:
// existing households keep their groups and month values untouched.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(resolve('supabase/migrations/0014_zero_budget_defaults.sql'), 'utf8')
/** The SQL outside function bodies ($$ … $$) and comments: what runs against existing rows. */
const topLevel = sql
  .replace(/\$\$[\s\S]*?\$\$/g, '')
  .replace(/--.*$/gm, '')
  .toLowerCase()

describe('0014_zero_budget_defaults', () => {
  it('changes no existing row', () => {
    expect(topLevel).not.toMatch(/\b(insert|update|delete|truncate|drop|alter)\b/)
    expect(topLevel).not.toMatch(/\bselect\b/)
  })

  it('seeds every group at zero, with no envelope', () => {
    const seed = /seed_budget_groups\(target_household_id[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(sql)?.[1] ?? ''
    const values = [...seed.matchAll(/\('([^']+)', '\w+', '\w+', (\w+)(?:::bigint)?, \d\)/g)].map((m) => [m[1], m[2]])
    expect(values).toEqual([
      ['Fixos', '0'],
      ['Cartões', '0'],
      ['Dia a dia', 'daily_cents'],
      ['Poupança', '0'],
      ['Outros', '0'],
    ])
    expect(sql).toMatch(/perform public\.seed_budget_groups\(new\.id, 0\);/)
  })
})

// Migration 0015 (onboarding, ADR-050): new households start not set up; households that already
// hold data are marked set up, empty ones are left for the onboarding.
const onboarding = readFileSync(resolve('supabase/migrations/0015_onboarding.sql'), 'utf8')
const onboardingTop = onboarding
  .replace(/\$\$[\s\S]*?\$\$/g, '')
  .replace(/--.*$/gm, '')
  .replace(/\s+/g, ' ')
  .toLowerCase()

describe('0015_onboarding', () => {
  it('new households start not set up and not skipped', () => {
    expect(onboardingTop).toContain('add column onboarding_done boolean not null default false')
    expect(onboardingTop).toContain('add column onboarding_skipped boolean not null default false')
  })

  it('backfill: done only for households with a transaction or an item', () => {
    const updates = [...onboardingTop.matchAll(/update public\.\w+[^;]*;/g)].map((m) => m[0])
    expect(updates).toHaveLength(1)
    const [backfill] = updates
    expect(backfill).toMatch(/^update public\.households h set onboarding_done = true where /)
    for (const table of ['transactions', 'recurring_items', 'month_entries']) {
      expect(backfill).toContain(`exists (select 1 from public.${table} `)
    }
    expect(backfill).not.toMatch(/\band\b/)
  })

  it('deletes nothing from existing rows', () => {
    expect(onboardingTop).not.toMatch(/\b(delete|truncate|drop)\b/)
  })

  it('finish_onboarding is for signed-in members only, and refuses a second full set-up', () => {
    expect(onboardingTop).toMatch(/revoke execute on function public\.finish_onboarding\([^)]*\) from public, anon;/)
    expect(onboardingTop).toMatch(/grant execute on function public\.finish_onboarding\([^)]*\) to authenticated;/)
    expect(onboarding).toContain("raise exception 'not_member'")
    expect(onboarding).toContain("raise exception 'onboarding_already_done'")
  })
})

// Migration 0016 (access periods, ADR-054): existing households keep no expiry; every table with
// household data keeps member reads and puts every write behind is_household_active().
const access = readFileSync(resolve('supabase/migrations/0016_access_periods.sql'), 'utf8')
const accessTop = access
  .replace(/\$\$[\s\S]*?\$\$/g, '')
  .replace(/--.*$/gm, '')
  .replace(/\s+/g, ' ')
  .toLowerCase()

describe('0016_access_periods', () => {
  it('adds the expiry with no default, so existing households stay without one', () => {
    expect(accessTop).toContain('add column access_expires_at timestamptz;')
    // Policies and triggers name operations; no statement changes a row.
    expect(accessTop).not.toMatch(/\bupdate public\.|\binsert into\b|\bdelete from\b|\btruncate\b/)
  })

  it('codes default to 60 days, null meaning no expiry', () => {
    expect(accessTop).toMatch(/add column access_days integer default 60 check \(access_days is null or/)
  })

  it('puts every household table behind the active check for writes, never for reads', async () => {
    const { TABLES } = await import('../src/domain/backup.ts')
    const loop = /foreach t in array array\[([\s\S]*?)\]/.exec(access)?.[1] ?? ''
    const looped = [...loop.matchAll(/'(\w+)'/g)].map((m) => m[1]).sort()
    // Tables created after 0016 carry their own policies (checked with their migration).
    const later = ['account_balance_history', 'import_batches']
    const householdData = TABLES.map((t) => t.name).filter((name) => !['households', 'household_members', ...later].includes(name))
    expect(looped).toEqual([...householdData].sort())
    expect(access).toMatch(/for select to authenticated\s+using \(public\.is_member\(household_id\)\)'/)
    for (const op of ['insert', 'update', 'delete']) {
      expect(access).toMatch(new RegExp(`for ${op} to authenticated[\\s\\S]*?public\\.is_household_active\\(household_id\\)`))
    }
    expect(access).toMatch(/members update their household while active"[\s\S]*?using \(public\.is_member\(id\) and public\.is_household_active\(id\)\)/)
  })

  it('members cannot move their own expiry, and onboarding refuses an expired household', () => {
    expect(access).toMatch(/current_user in \('anon', 'authenticated'\)/)
    expect(access).toContain("raise exception 'access_expired'")
  })

  it('admin RPCs check the admin first and are closed to anon', () => {
    for (const fn of ['list_households', 'extend_access', 'approve_request', 'create_invite', 'list_requests']) {
      const body = new RegExp(`create function public\\.${fn}\\([\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`).exec(access)?.[1] ?? ''
      expect(body, fn).toContain('perform public.assert_admin();')
      expect(accessTop).toMatch(new RegExp(`revoke execute on function public\\.${fn}\\([^)]*\\) from public, anon;`))
    }
  })
})

// Migration 0017 (feedback, ADR-055): users only insert and read their own rows, through column
// grants that leave out the author, the household, the date, the status and the admin's note.
const feedback = readFileSync(resolve('supabase/migrations/0017_feedback.sql'), 'utf8')
const feedbackTop = feedback
  .replace(/\$\$[\s\S]*?\$\$/g, '')
  .replace(/--.*$/gm, '')
  .replace(/\s+/g, ' ')
  .toLowerCase()

describe('0017_feedback', () => {
  it('lets clients insert only what they wrote and where from, and never read the admin note', () => {
    expect(feedbackTop).toContain('alter table public.feedback enable row level security;')
    expect(feedbackTop).toContain('revoke all on public.feedback from anon, authenticated;')
    const grants = [...feedbackTop.matchAll(/grant (\w+)(?: \(([^)]*)\))? on public\.feedback to (\w+);/g)].map((m) => [m[1], m[2], m[3]])
    expect(grants).toHaveLength(2)
    expect(grants[0]).toEqual(['insert', 'type, message, route, app_version, user_agent, viewport', 'authenticated'])
    expect(grants[1][0]).toBe('select')
    expect(grants[1][1]).not.toContain('admin_note')
  })

  it('does not depend on the household, so an expired one can still send', () => {
    expect(feedbackTop).not.toContain('is_household_active')
    expect(feedbackTop).not.toContain('is_member')
  })

  it('the message limits match the app', async () => {
    const { MAX_FEEDBACK_MESSAGE, MAX_FEEDBACK_PER_DAY } = await import('../src/domain/feedback.ts')
    expect(feedback).toContain(`char_length(message) between 1 and ${MAX_FEEDBACK_MESSAGE}`)
    expect(feedback).toContain(`>= ${MAX_FEEDBACK_PER_DAY} then`)
  })

  it('admin RPCs check the admin first and are closed to anon', () => {
    for (const fn of ['list_feedback', 'update_feedback', 'count_new_feedback']) {
      const body = new RegExp(`create function public\\.${fn}\\([\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`).exec(feedback)?.[1] ?? ''
      expect(body, fn).toMatch(/^\s*begin\s+perform public\.assert_admin\(\);/)
      expect(feedbackTop).toMatch(new RegExp(`revoke execute on function public\\.${fn}\\([^)]*\\) from public, anon;`))
    }
  })
})

// Migration 0018 (emergency fund, ADR-056): one marked savings box per household; no existing row
// is changed.
const emergency = readFileSync(resolve('supabase/migrations/0018_emergency_fund.sql'), 'utf8')
  .replace(/--.*$/gm, '')
  .replace(/\s+/g, ' ')
  .toLowerCase()

describe('0018_emergency_fund', () => {
  it('allows one emergency fund per household, on a savings box only', () => {
    expect(emergency).toContain('add column is_emergency_fund boolean not null default false')
    expect(emergency).toContain("check (not is_emergency_fund or type = 'savings')")
    expect(emergency).toMatch(/create unique index \w+ on public\.accounts \(household_id\) where is_emergency_fund;/)
  })

  it('accepts the same months as the app and changes no row', async () => {
    const { COVERAGE_OPTIONS } = await import('../src/domain/emergencyFund.ts')
    expect(emergency).toContain(`emergency_fund_months in (${COVERAGE_OPTIONS.join(', ')})`)
    expect(emergency).not.toMatch(/\b(update|insert|delete|drop|truncate)\b/)
  })
})

// Migration 0019 (P-9 additions): columns only, each limited to the accounts it makes sense on.
const reminders = readFileSync(resolve('supabase/migrations/0019_fund_follow_and_reminders.sql'), 'utf8')
  .replace(/--.*$/gm, '')
  .replace(/\s+/g, ' ')
  .toLowerCase()

describe('0019_fund_follow_and_reminders', () => {
  it('only an emergency fund follows the suggestion, only a savings box "não rende"', () => {
    expect(reminders).toContain('check (not follow_suggestion or is_emergency_fund)')
    expect(reminders).toContain("check (not no_yield or type = 'savings')")
  })

  it('adds the baseline of the notice and changes no row', () => {
    for (const column of ['last_notified_suggestion', 'last_notified_at', 'last_notified_months']) {
      expect(reminders).toContain(`add column ${column} `)
    }
    expect(reminders).not.toMatch(/\b(update|insert|delete|drop|truncate)\b/)
  })
})

// Migration 0020 (household members, ADR-057). Its behavior is checked by rls-check; here, what a
// run against the live project can't show (the backfill) and what must match the app.
const members = readFileSync(resolve('supabase/migrations/0020_household_members.sql'), 'utf8')
  .replace(/--.*$/gm, '')
  .replace(/\s+/g, ' ')
  .toLowerCase()

describe('0020_household_members', () => {
  it('fills in the author only where a household has exactly one member', () => {
    expect(members).toMatch(
      /update public\.%i r set created_by = only_member\.user_id from \([^;]*group by household_id having count\(\*\) = 1\) only_member where only_member\.household_id = r\.household_id and r\.created_by is null/,
    )
    expect(members.match(/set created_by =/g)).toHaveLength(1)
  })

  it('stamps the author on every table that has one', () => {
    const tables = "array['transactions', 'recurring_items', 'recurring_amounts', 'month_entries']"
    expect(members.split(tables)).toHaveLength(3)
    expect(members).toContain("if current_user in ('anon', 'authenticated') then")
    expect(members).toMatch(/before insert or update on public\.%i for each row execute function public\.stamp_created_by\(\)/)
  })

  it('a code that joins a household is bound to an email and creates none', () => {
    expect(members).toContain('email is not null and not creates_household and access_days is null and access_until is null')
  })

  it('the limits match the app', async () => {
    const { MAX_DISPLAY_NAME, MAX_MEMBERS, MAX_PENDING_INVITES } = await import('../src/domain/members.ts')
    expect(members).toContain(`as $$ select ${MAX_MEMBERS} $$`)
    expect(members).toContain(`>= ${MAX_PENDING_INVITES} then raise exception 'invite_limit'`)
    expect(members).toContain(`not between 1 and ${MAX_DISPLAY_NAME} then`)
  })

  it('member RPCs resolve the household from the caller and are closed to anon', () => {
    for (const [fn, write] of [
      ['list_members', false],
      ['list_member_invites', false],
      ['create_member_invite', true],
      ['cancel_member_invite', true],
      ['remove_member', true],
      ['set_display_name', true],
    ]) {
      const body = new RegExp(`create function public\\.${fn}\\([\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`).exec(members)?.[1] ?? ''
      expect(body, fn).toContain(`mine uuid := public.my_household_id(${write});`)
      expect(members).toMatch(new RegExp(`revoke execute on function public\\.${fn}\\([^)]*\\) from public, anon;`))
    }
  })
})

// Migration 0021 (category necessity, ADR-059): a plain column; no per-name defaults, no policy change.
const necessity = readFileSync(resolve('supabase/migrations/0021_category_necessity.sql'), 'utf8')
  .replace(/--.*$/gm, '')
  .replace(/\s+/g, ' ')
  .toLowerCase()

describe('0021_category_necessity', () => {
  it('adds a checked column that starts unclassified', () => {
    expect(necessity).toContain(
      "add column necessity text not null default 'unclassified' check (necessity in ('essential', 'superfluous', 'unclassified'))",
    )
  })

  it('does not classify any category by name and does not touch policies', () => {
    expect(necessity).not.toMatch(/\b(update|insert|delete)\b/)
    expect(necessity).not.toMatch(/policy/)
  })
})

// Migration 0022 (cards out of use, ADR-061): a plain column, no data change, no policy change.
const cardInUse = readFileSync(resolve('supabase/migrations/0022_card_in_use.sql'), 'utf8')
  .replace(/--.*$/gm, '')
  .replace(/\s+/g, ' ')
  .toLowerCase()

describe('0022_card_in_use', () => {
  it('adds a column that leaves every account in use', () => {
    expect(cardInUse).toContain('alter table public.accounts add column in_use boolean not null default true')
    expect(cardInUse).not.toMatch(/\b(update|insert|delete)\b|policy/)
  })
})

// Migration 0023 (history import, ADR-060): the import and undo functions run only with the secret
// key; clients never write a batch; observed balances follow the household rules (ADR-054).
const historyImport = readFileSync(resolve('supabase/migrations/0023_history_import.sql'), 'utf8')
const historyFlat = historyImport.replace(/--.*$/gm, '').replace(/\s+/g, ' ').toLowerCase()

describe('0023_history_import', () => {
  it('only service_role may call the import and the undo', () => {
    for (const fn of ['import_history_batch(jsonb)', 'undo_history_batch(uuid, text)']) {
      expect(historyFlat).toContain(`revoke execute on function public.${fn} from public, anon, authenticated;`)
      expect(historyFlat).toContain(`grant execute on function public.${fn} to service_role;`)
    }
    expect(historyFlat.match(/grant execute/g)).toHaveLength(2)
    for (const helper of ['history_import_balances', 'history_import_start_month', 'history_import_fingerprint', 'history_import_account', 'history_import_balance_diff']) {
      expect(historyFlat).toMatch(new RegExp(`revoke execute on function public\\.${helper}\\([^)]*\\) from public, anon, authenticated;`))
    }
  })

  it('import_batches: members read, clients write nothing', () => {
    expect(historyFlat).toContain('revoke insert, update, delete, truncate on public.import_batches from authenticated;')
    const policies = [...historyFlat.matchAll(/create policy "[^"]+" on public\.import_batches for (\w+)/g)].map((m) => m[1])
    expect(policies).toEqual(['select'])
  })

  it('account_balance_history: read always, write only while active', () => {
    const policies = [...historyFlat.matchAll(/create policy "[^"]+" on public\.account_balance_history for (\w+)/g)].map((m) => m[1])
    expect(policies).toEqual(['select', 'insert', 'update', 'delete'])
    expect(historyFlat.match(/is_household_active\(household_id\)/g)?.length).toBe(4)
  })

  it('checks balances, paid statements and the months from the cutoff on before it commits', () => {
    const body = /create function public\.import_history_batch\([\s\S]*?\$\$([\s\S]*?)\$\$/.exec(historyImport)?.[1] ?? ''
    for (const error of ['earlier_batch', 'cutoff_changed', 'balances_changed_since_plan', 'balance_changed', 'statement_left_to_pay', 'not_before_cutoff', 'cutoff_months_changed']) {
      expect(body).toContain(`'${error}'`)
    }
    // It never closes a month.
    expect(body).not.toMatch(/month_settings/)
  })

  it('changes no existing row outside its functions', () => {
    const top = historyImport.replace(/\$\$[\s\S]*?\$\$/g, '').replace(/--.*$/gm, '').toLowerCase()
    expect(top).not.toMatch(/\binsert into\b|\bupdate public\.|\bdelete from\b/)
  })
})

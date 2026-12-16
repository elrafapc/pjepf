// History load, write mode (T21, ADR-060). Turns the dry run's records into ONE payload for the
// database function import_history_batch (migration 0023), which writes it in one transaction and
// rolls everything back when a check fails. Before anything is sent, the same checks run here in
// memory against the household's state (simulate), so a payload that would move a balance is never
// sent at all. Nothing personal lives here: names come from the sheet, the map and the household.
import { createHash } from 'node:crypto'
import { defaultAccountColor } from '../../src/domain/accountColor.ts'
import { statementDates } from '../../src/domain/installments.ts'
import { formatBRL } from '../../src/domain/money.ts'
import { addMonths, compareMonths, monthLabel, monthOf, type Month } from '../../src/domain/month.ts'
import type { ItemKind } from '../../src/domain/recurrence.ts'
import { balancesOf, type AppAccount, type AppState } from './appState.ts'
import { normalize } from './layout.ts'
import { FIRST_MONTH, LAST_MONTH, type ImportMap, type ImportRecord, type RecordType } from './mapping.ts'

/** The history ends in nov/2026, so the app's first month with data must be dez/2026 (ADR-023). */
export const REQUIRED_CUTOFF: Month = addMonths(LAST_MONTH, 1)
export const OWNER_SALARY_NAME = 'Pró-labore'
export const NEW_CHECKING_NAME = 'Conta corrente'
export const NEW_FUND_NAME = 'Reserva de emergência'

export type NewAccount = {
  ref: string
  type: 'card' | 'checking' | 'savings'
  name: string
  color: string
  closing_day: number | null
  due_day: number | null
  /** Cards the import creates only hold past statements: out of use (ADR-061). */
  in_use: boolean
  is_emergency_fund: boolean
}

export type HistoryPayload = {
  household_id: string
  batch_id: string
  source_hash: string
  cutoff: Month
  /** account id → balance seen when the plan was built; the database refuses if one moved since. */
  expected_balances: Record<string, number>
  new_accounts: NewAccount[]
  /** Ref (new account) or id of the conta corrente that pays the statements. */
  checking: string | null
  /** Ref or id of the box the month-end balances belong to. */
  emergency_fund: string | null
  entries: { month: Month; kind: ItemKind; name: string; amount_cents: number }[]
  owner_salary: { name: string; start_month: Month; end_month: Month; months: { month: Month; amount_cents: number }[] } | null
  statements: { card: string; invoice_month: Month; amount_cents: number; closing_date: string; due_date: string; description: string }[]
  balances: { month: Month; balance_cents: number }[]
  /** Ref or id → cents added to its opening balance. */
  opening_deltas: Record<string, number>
}

export type WritePlan = {
  /** Months with plan lines or statements: the N of "IMPORTAR N MESES". */
  months: Month[]
  balanceMonths: Month[]
  rows: { accounts: number; month_entries: number; recurring_items: number; transactions: number; account_balance_history: number }
  /** ref or id → how the plan names the account. */
  labels: Record<string, string>
  /** card ref or id → its number in the dry run's report ("card #2"), when names are hidden. */
  cardNumbers: Record<string, number>
  statementsByCard: { ref: string; count: number; cents: number }[]
  ownerSalary: { start: Month; end: Month; filledWithZero: Month[]; merged: Month[] } | null
  confirmation: string
}

export type Built = { payload: HistoryPayload; plan: WritePlan; problems: string[] }

/** Batch id and source hash: sha256 of the spreadsheet followed by the map (ADR-060). */
export function batchIdentity(file: Uint8Array, map: Uint8Array | string): { id: string; hash: string } {
  const hash = createHash('sha256').update(file).update(map).digest('hex')
  return { id: `history-${hash.slice(0, 12)}`, hash }
}

const ENTRY_KIND: Partial<Record<RecordType, ItemKind>> = {
  business_revenue: 'business_revenue',
  business_cost: 'business_cost',
  personal_income: 'personal_income',
  fixed: 'fixed',
  other_outflow: 'other_outflow',
  // RETIRADA rows: à vista spending written like "outras" (ADR-060).
  cash_spending: 'other_outflow',
}

const byMonth = (a: { month: Month }, b: { month: Month }) => compareMonths(a.month, b.month)

export function confirmationPhrase(months: number): string {
  return `IMPORTAR ${months} MESES`
}

export type BuildInput = {
  records: ImportRecord[]
  app: AppState
  householdId: string
  batch: { id: string; hash: string }
  map?: ImportMap
  createAccounts?: boolean
}

/** The payload and its plan; `problems` lists everything that refuses a write. */
export function buildPayload({ records, app, householdId, batch, map = {}, createAccounts = false }: BuildInput): Built {
  const problems: string[] = []
  const cutoff = REQUIRED_CUTOFF
  if (app.startMonth !== cutoff) {
    problems.push(
      `the household's first month with data is ${app.startMonth ? monthLabel(app.startMonth) : 'none'}, not ${monthLabel(cutoff)}: ` +
        `the history ends in ${monthLabel(LAST_MONTH)} and must end right before the app's first month`,
    )
  }
  if (app.importedRows > 0) problems.push(`an earlier history batch is in the household (${app.importedRows} row(s)): run --undo <batch> first`)
  const pending = records.filter((r) => r.pending || r.type === 'unclassified')
  if (pending.length) problems.push(`${pending.length} pending row(s): the map must cover every row`)
  const late = records.filter((r) => compareMonths(r.month, cutoff) >= 0)
  if (late.length) problems.push(`${late.length} record(s) in or after ${monthLabel(cutoff)}`)

  const labels: Record<string, string> = {}
  const newAccounts: NewAccount[] = []
  const active = app.accounts.filter((a) => !a.archived)
  let cardCount = app.accounts.filter((a) => a.type === 'card').length

  // Cards: the map's name against the household's active cards, without case or accents.
  const cardRefs = new Map<string, { ref: string; days: { closingDay: number; dueDay: number } | null; name: string }>()
  const cardNames = [...new Set(records.flatMap((r) => (r.type === 'card_statement' && r.card ? [r.card] : [])))]
  const mapDays = new Map(Object.entries(map.cardDays ?? {}).map(([name, days]) => [normalize(name), days]))
  const cardNumbers: Record<string, number> = {}
  cardNames.forEach((name, index) => {
    const existing = active.filter((a) => a.type === 'card' && normalize(a.name) === normalize(name))
    if (existing.length > 1) problems.push(`more than one active card matches "${name}"`)
    const found = existing[0]
    if (found) {
      const days = found.closingDay !== null && found.dueDay !== null ? { closingDay: found.closingDay, dueDay: found.dueDay } : null
      cardRefs.set(name, { ref: found.id, days, name: found.name })
      labels[found.id] = `card ${found.name}`
      cardNumbers[found.id] = index + 1
      return
    }
    const ref = `new:card:${newAccounts.length + 1}`
    const days = mapDays.get(normalize(name)) ?? null
    cardRefs.set(name, { ref, days, name })
    labels[ref] = `card ${name} (new)`
    cardNumbers[ref] = index + 1
    if (!createAccounts) problems.push(`card "${name}" is missing: create it with --create-accounts`)
    else if (!days || !validDay(days.closingDay) || !validDay(days.dueDay)) {
      problems.push(`card "${name}" has no closing and due days in the map (cardDays)`)
    }
    newAccounts.push({
      ref,
      type: 'card',
      name,
      color: defaultAccountColor('card', cardCount++),
      closing_day: days?.closingDay ?? null,
      due_day: days?.dueDay ?? null,
      in_use: false,
      is_emergency_fund: false,
    })
  })

  const statements = records.filter((r) => r.type === 'card_statement')
  let checking: string | null = null
  if (statements.length) {
    const accounts = active.filter((a) => a.type === 'checking')
    if (accounts.length > 1) problems.push('more than one active conta corrente: the statements would not know which one pays them')
    if (accounts[0]) checking = accounts[0].id
    else {
      checking = 'new:checking'
      if (!createAccounts) problems.push('the household has no conta corrente: create it with --create-accounts')
      newAccounts.push(plainAccount(checking, 'checking', NEW_CHECKING_NAME, false))
    }
    labels[checking] = accounts[0] ? 'conta corrente' : 'conta corrente (new)'
  }

  const balanceRecords = records.filter((r) => r.type === 'savings_balance').sort(byMonth)
  let fund: string | null = null
  if (balanceRecords.length) {
    const found = app.accounts.find((a) => a.isEmergencyFund)
    if (found) fund = found.id
    else {
      fund = 'new:emergency-fund'
      if (!createAccounts) problems.push('the household has no emergency-fund box: create it with --create-accounts')
      newAccounts.push(plainAccount(fund, 'savings', NEW_FUND_NAME, true))
    }
    labels[fund] = found ? 'emergency fund' : 'emergency fund (new)'
  }

  const entries = records
    .filter((r) => !r.isOwnerSalary && ENTRY_KIND[r.type])
    .map((r) => ({ month: r.month, kind: ENTRY_KIND[r.type]!, name: r.name.trim(), amount_cents: r.amountCents }))

  // The owner's salary: one item ended before the cutoff, one done entry per month (summed when
  // the sheet has two rows in a month; R$ 0,00 in a month inside its span that has none).
  const salary = records.filter((r) => r.isOwnerSalary).sort(byMonth)
  let ownerSalary: HistoryPayload['owner_salary'] = null
  let salaryPlan: WritePlan['ownerSalary'] = null
  if (salary.length) {
    const sums = new Map<Month, number>()
    const merged: Month[] = []
    for (const r of salary) {
      if (sums.has(r.month)) merged.push(r.month)
      sums.set(r.month, (sums.get(r.month) ?? 0) + r.amountCents)
    }
    const start = salary[0]!.month
    const end = salary.at(-1)!.month
    const months: { month: Month; amount_cents: number }[] = []
    const filledWithZero: Month[] = []
    for (let m = start; compareMonths(m, end) <= 0; m = addMonths(m, 1)) {
      if (!sums.has(m)) filledWithZero.push(m)
      months.push({ month: m, amount_cents: sums.get(m) ?? 0 })
    }
    ownerSalary = { name: OWNER_SALARY_NAME, start_month: start, end_month: end, months }
    salaryPlan = { start, end, filledWithZero, merged: [...new Set(merged)] }
  }

  const payloadStatements: HistoryPayload['statements'] = []
  const totals = new Map<string, { count: number; cents: number }>()
  for (const r of statements.sort(byMonth)) {
    const card = cardRefs.get(r.card ?? '')
    if (!card?.days) continue
    const invoice = r.invoiceMonth ?? r.month
    const dates = statementDates(invoice, card.days)
    payloadStatements.push({
      card: card.ref,
      invoice_month: invoice,
      amount_cents: r.amountCents,
      // A statement that closed before the history starts is dated in its first month, so the
      // household's first month with data is that month and not the one before.
      closing_date: dates.closingDate < FIRST_MONTH ? FIRST_MONTH : dates.closingDate,
      due_date: dates.dueDate,
      // The same text "Pagar fatura" writes (src/data/cards.ts).
      description: `Fatura ${card.name} ${monthLabel(invoice)}`,
    })
    const total = totals.get(card.ref) ?? { count: 0, cents: 0 }
    totals.set(card.ref, { count: total.count + 1, cents: total.cents + r.amountCents })
  }
  if (statements.length && payloadStatements.length !== statements.length && !problems.some((p) => p.startsWith('card "'))) {
    problems.push('some statements have a card without closing and due days')
  }

  // The statements are paid from checking: its opening balance rises by what they paid, so its
  // balance today stays where it is (ADR-060).
  const paid = payloadStatements.reduce((total, s) => total + s.amount_cents, 0)
  const openingDeltas: Record<string, number> = checking && paid ? { [checking]: paid } : {}

  const payload: HistoryPayload = {
    household_id: householdId,
    batch_id: batch.id,
    source_hash: batch.hash,
    cutoff,
    expected_balances: balancesOf(app),
    new_accounts: newAccounts,
    checking,
    emergency_fund: fund,
    entries,
    owner_salary: ownerSalary,
    statements: payloadStatements,
    balances: balanceRecords.map((r) => ({ month: r.month, balance_cents: r.amountCents })),
    opening_deltas: openingDeltas,
  }

  const months = [...new Set([...entries.map((e) => e.month), ...(ownerSalary?.months.map((m) => m.month) ?? []), ...payloadStatements.map((s) => s.invoice_month)])].sort(compareMonths)
  const plan: WritePlan = {
    months,
    balanceMonths: payload.balances.map((b) => b.month),
    rows: {
      accounts: newAccounts.length,
      month_entries: entries.length + (ownerSalary?.months.length ?? 0),
      recurring_items: ownerSalary ? 1 : 0,
      transactions: payloadStatements.length * 3,
      account_balance_history: payload.balances.length,
    },
    labels,
    cardNumbers,
    statementsByCard: [...totals].map(([ref, t]) => ({ ref, ...t })),
    ownerSalary: salaryPlan,
    confirmation: confirmationPhrase(months.length),
  }
  return { payload, plan, problems }
}

function validDay(day: number): boolean {
  return Number.isInteger(day) && day >= 1 && day <= 31
}

function plainAccount(ref: string, type: 'checking' | 'savings', name: string, fund: boolean): NewAccount {
  return { ref, type, name, color: defaultAccountColor(type), closing_day: null, due_day: null, in_use: true, is_emergency_fund: fund }
}

export type Check = { label: string; ok: boolean; detail?: string }

export type Simulation = {
  checks: Check[]
  before: Record<string, number>
  after: Record<string, number>
  /** The household's first month with data once the batch is in (getHouseholdStartMonth's rule). */
  startMonthAfter: Month | null
}

/**
 * The database function's checks, run in memory against the household's state: what the batch
 * would do to every account's balance, to the statements it writes, and to the months from the
 * cutoff on. A write is refused here when any fails, and the database refuses it again.
 */
export function simulate(payload: HistoryPayload, app: AppState): Simulation {
  const before: Record<string, number> = balancesOf(app)
  for (const account of payload.new_accounts) before[account.ref] = 0
  const after = { ...before }
  const add = (ref: string, cents: number) => {
    after[ref] = (after[ref] ?? Number.NaN) + cents
  }
  const statementSums = new Map<string, number>()
  for (const m of app.movements) {
    if (m.invoiceMonth) statementSums.set(`${m.accountId}|${m.invoiceMonth}`, (statementSums.get(`${m.accountId}|${m.invoiceMonth}`) ?? 0) + m.amountCents)
  }
  const preloaded = new Set(app.movements.filter((m) => m.type === 'preloaded_statement').map((m) => `${m.accountId}|${m.invoiceMonth}`))
  const statementKeys: string[] = []
  const clashes: string[] = []
  for (const s of payload.statements) {
    const key = `${s.card}|${s.invoice_month}`
    if (preloaded.has(key)) clashes.push(monthLabel(s.invoice_month))
    add(s.card, -s.amount_cents) // pre-loaded statement
    add(payload.checking ?? '', -s.amount_cents) // payment leaves checking
    add(s.card, s.amount_cents) // and pays the card
    statementSums.set(key, (statementSums.get(key) ?? 0) - s.amount_cents + s.amount_cents)
    statementKeys.push(key)
  }
  for (const [ref, cents] of Object.entries(payload.opening_deltas)) add(ref, cents)

  const moved = Object.keys({ ...before, ...after }).filter((ref) => before[ref] !== after[ref])
  const unpaid = [...new Set(statementKeys)].filter((key) => statementSums.get(key) !== 0)
  const cutoff = payload.cutoff
  const late = [
    ...payload.entries.map((e) => e.month),
    ...(payload.owner_salary ? [payload.owner_salary.end_month] : []),
    ...payload.statements.flatMap((s) => [s.invoice_month, monthOf(s.closing_date), monthOf(s.due_date)]),
    ...payload.balances.map((b) => b.month),
  ].filter((m) => compareMonths(m, cutoff) >= 0)

  const firsts = [
    app.startMonth,
    ...payload.entries.map((e) => e.month),
    payload.owner_salary?.start_month ?? null,
    ...payload.statements.flatMap((s) => [monthOf(s.closing_date), monthOf(s.due_date)]),
  ].filter((m): m is Month => m !== null)
  const startMonthAfter = firsts.length ? firsts.sort(compareMonths)[0]! : null

  const checks: Check[] = [
    {
      label: "every account's balance today is identical before and after, to the cent",
      ok: moved.length === 0,
      ...(moved.length ? { detail: `would change: ${moved.join(', ')}` } : {}),
    },
    {
      label: 'no imported statement is left to pay (each nets to zero on its card)',
      ok: unpaid.length === 0 && clashes.length === 0,
      ...(unpaid.length || clashes.length ? { detail: [...unpaid, ...clashes.map((m) => `already pre-loaded: ${m}`)].join(', ') } : {}),
    },
    {
      label: `nothing is written in or after ${monthLabel(cutoff)}, so ${monthLabel(cutoff)} on (plan, actuals, statements) is unchanged`,
      ok: late.length === 0,
      ...(late.length ? { detail: [...new Set(late)].map(monthLabel).join(', ') } : {}),
    },
    {
      label: `the pró-labore item ends before ${monthLabel(cutoff)} and is not in its plan`,
      ok: !payload.owner_salary || compareMonths(payload.owner_salary.end_month, cutoff) < 0,
    },
    { label: 'imported months stay open (the import writes no month settings)', ok: true },
    {
      label: 'only opening balances absorb the past (one per account that pays a statement)',
      ok: Object.keys(payload.opening_deltas).every((ref) => ref === payload.checking),
    },
  ]
  return { checks, before, after, startMonthAfter }
}

export type Flags = { redact?: boolean; names?: boolean }

function moneyOf(flags: Flags) {
  return (cents: number) => (flags.redact ? 'R$ •••' : formatBRL(cents))
}

function labelOf(plan: WritePlan, accounts: AppAccount[], flags: Flags) {
  return (ref: string) => {
    const account = accounts.find((a) => a.id === ref)
    const label = plan.labels[ref] ?? (account ? (account.type === 'card' ? `card ${account.name}` : account.type) : ref)
    if (flags.names || !label.startsWith('card ')) return label
    const number = plan.cardNumbers[ref]
    return `card ${number ? `#${number}` : `(not imported) ${ref.slice(0, 8)}`}${label.endsWith('(new)') ? ' (new)' : ''}`
  }
}

/** The write plan, the planned checks and what would block a write. */
export function formatPlan(built: Built, sim: Simulation, app: AppState, flags: Flags = {}): string {
  const { plan, payload, problems } = built
  const money = moneyOf(flags)
  const label = labelOf(plan, app.accounts, flags)
  const lines: string[] = ['WRITE PLAN (what --write would send, as one database operation)', '']
  const span = (months: Month[]) => (months.length ? `${monthLabel(months[0]!)}–${monthLabel(months.at(-1)!)} (${months.length})` : 'none')
  lines.push(
    `Batch: ${payload.batch_id} · cutoff ${monthLabel(payload.cutoff)} · household ${payload.household_id}`,
    `Months: ${span(plan.months)} · month-end balances: ${span(plan.balanceMonths)}`,
    `Rows: accounts ${plan.rows.accounts} · month_entries ${plan.rows.month_entries} · recurring_items ${plan.rows.recurring_items} · ` +
      `transactions ${plan.rows.transactions} · account_balance_history ${plan.rows.account_balance_history}`,
  )
  if (payload.new_accounts.length) {
    lines.push('Accounts created (--create-accounts), starting at zero:')
    for (const a of payload.new_accounts) {
      const days = a.type === 'card' ? ` · closes ${a.closing_day ?? '?'}, due ${a.due_day ?? '?'} · ${a.in_use ? 'in use' : 'out of use'}` : ''
      lines.push(`  - ${label(a.ref)}${days}`)
    }
  }
  if (plan.statementsByCard.length) {
    lines.push('Statements (pre-loaded on the card + paid from the conta corrente on the due date):')
    for (const s of plan.statementsByCard) lines.push(`  - ${label(s.ref)}: ${s.count} statements, ${money(s.cents)}`)
    const moved = payload.statements.filter((s) => s.closing_date === FIRST_MONTH).length
    if (moved) lines.push(`  ${moved} of them closed before ${monthLabel(FIRST_MONTH)} and are dated on its 1st`)
  }
  if (plan.ownerSalary) {
    const o = plan.ownerSalary
    lines.push(
      `Pró-labore: one recurring item ${monthLabel(o.start)}–${monthLabel(o.end)}, a done entry per month` +
        (o.merged.length ? ` (two rows added in ${o.merged.map(monthLabel).join(', ')})` : '') +
        (o.filledWithZero.length ? ` (zero in ${o.filledWithZero.map(monthLabel).join(', ')})` : ''),
    )
  }
  const zeros = payload.balances.filter((b) => b.balance_cents === 0).map((b) => monthLabel(b.month))
  if (zeros.length) lines.push(`Month-end balances of zero imported as real values: ${zeros.join(', ')}`)
  const deltas = Object.entries(payload.opening_deltas)
  lines.push(deltas.length ? 'Opening balance changes:' : 'Opening balance changes: none')
  for (const [ref, cents] of deltas) lines.push(`  - ${label(ref)}: +${money(cents)}`)
  lines.push('')

  lines.push('Balances today (before → after):')
  for (const ref of Object.keys(sim.before)) {
    const same = sim.before[ref] === sim.after[ref]
    lines.push(`  ${same ? '=' : '≠'} ${label(ref)}: ${money(sim.before[ref]!)} → ${money(sim.after[ref]!)}`)
  }
  lines.push(`First month with data after the import: ${sim.startMonthAfter ? monthLabel(sim.startMonthAfter) : 'none'}`, '')

  lines.push('Planned checks (run again by the database inside the same transaction; any failure rolls back everything):')
  for (const c of sim.checks) lines.push(`  ${c.ok ? 'OK  ' : 'FAIL'} ${c.label}${c.detail ? ` — ${c.detail}` : ''}`)
  lines.push(`  ·    the database also compares a fingerprint of every row ${monthLabel(payload.cutoff)} on is computed from`, '')

  if (problems.length) lines.push('Write refused until fixed:', ...problems.map((p) => `  ! ${p}`))
  else lines.push(`Ready. --write asks you to type: ${plan.confirmation}`)
  return lines.join('\n')
}

export type ImportResult = {
  batch_id: string
  counts: Record<string, number>
  opening_deltas: Record<string, number>
  balances_before: Record<string, number>
  balances_after: Record<string, number>
  start_month: Month | null
}

export type UndoResult = {
  batch_id: string
  counts: Record<string, number>
  balances_before: Record<string, number>
  balances_after: Record<string, number>
}

/** The database side, injected so tests use a fake. The real one is scripts/import/db.ts. */
export type HistoryDb = {
  readState(householdId: string): Promise<{ exists: boolean; state: AppState }>
  importBatch(payload: HistoryPayload): Promise<ImportResult>
  undoBatch(householdId: string, batchId: string): Promise<UndoResult>
}

/** Asks the person to type `expected`; false when it is not typed exactly, or there is no terminal. */
export type Confirm = (question: string, expected: string) => Promise<boolean>

export type Out = (line: string) => void

function compareBalances(out: Out, before: Record<string, number>, after: Record<string, number>, flags: Flags, names: (id: string) => string): boolean {
  const money = moneyOf(flags)
  let same = true
  for (const id of Object.keys({ ...before, ...after })) {
    const ok = before[id] === after[id]
    same &&= ok
    out(`  ${ok ? '=' : '≠'} ${names(id)}: ${before[id] === undefined ? '—' : money(before[id])} → ${after[id] === undefined ? '—' : money(after[id])}`)
  }
  return same
}

const accountName = (app: AppState, flags: Flags) => (id: string) => {
  const a = app.accounts.find((x) => x.id === id)
  return a ? `${a.type} ${flags.names ? `"${a.name}"` : id.slice(0, 8)}` : id.slice(0, 8)
}

/** Sends a built and checked batch, after the typed confirmation; then reads every balance again. */
export async function runWrite(
  { db, confirm, out }: { db: HistoryDb; confirm: Confirm; out: Out },
  built: Built,
  sim: Simulation,
  flags: Flags = {},
): Promise<number> {
  const { payload, plan, problems } = built
  if (problems.length) {
    out('Nothing written: fix the problems above first.')
    return 1
  }
  if (sim.checks.some((c) => !c.ok)) {
    out('Nothing written: a planned check fails, so the database would roll the batch back.')
    return 1
  }
  const confirmed = await confirm(`Type ${plan.confirmation} to write ${plan.months.length} months into household ${payload.household_id}: `, plan.confirmation)
  if (!confirmed) {
    out('Not confirmed: nothing written.')
    return 1
  }
  let result: ImportResult
  try {
    result = await db.importBatch(payload)
  } catch (error) {
    out(`The database refused the batch and rolled everything back: ${error instanceof Error ? error.message : String(error)}`)
    const { state } = await db.readState(payload.household_id)
    const same = compareBalances(out, payload.expected_balances, balancesOf(state), flags, accountName(state, flags))
    out(same ? 'Balances read again: unchanged. Nothing was written.' : 'WARNING: balances read again differ from before the attempt.')
    return 1
  }
  const { state } = await db.readState(payload.household_id)
  out(`Written: batch ${result.batch_id} · ${Object.entries(result.counts).map(([t, n]) => `${t} ${n}`).join(' · ')}`)
  out('Balances today, read again from the database (before → after):')
  const same = compareBalances(out, result.balances_before, balancesOf(state), flags, accountName(state, flags))
  out(`First month with data now: ${result.start_month ? monthLabel(result.start_month) : 'none'}`)
  out(same ? 'Every balance is identical.' : 'WARNING: a balance differs. Undo with --undo ' + result.batch_id)
  return same ? 0 : 1
}

/** Removes a batch whole, after the typed confirmation, and checks the balances again. */
export async function runUndo(
  { db, confirm, out }: { db: HistoryDb; confirm: Confirm; out: Out },
  householdId: string,
  batchId: string,
  flags: Flags = {},
): Promise<number> {
  const phrase = `DESFAZER ${batchId}`
  if (!(await confirm(`Type ${phrase} to remove that batch from household ${householdId}: `, phrase))) {
    out('Not confirmed: nothing removed.')
    return 1
  }
  let result: UndoResult
  try {
    result = await db.undoBatch(householdId, batchId)
  } catch (error) {
    out(`The database refused the undo and changed nothing: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
  const { state } = await db.readState(householdId)
  out(`Removed: batch ${result.batch_id} · ${Object.entries(result.counts).map(([t, n]) => `${t} ${n}`).join(' · ')}`)
  out('Balances today, read again (before → after; a removed account was at R$ 0,00):')
  const after = balancesOf(state)
  const kept = Object.fromEntries(Object.entries(result.balances_before).filter(([id]) => id in after))
  const same = compareBalances(out, kept, after, flags, accountName(state, flags))
  out(same ? 'Every remaining balance is identical.' : 'WARNING: a balance differs.')
  return same ? 0 : 1
}

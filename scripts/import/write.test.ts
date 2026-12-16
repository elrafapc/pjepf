// T21 write mode (ADR-060). Fake data only: every record, account, amount and name here is made up.
import { balancesOf, type AppState } from './appState.ts'
import type { ImportRecord } from './mapping.ts'
import {
  batchIdentity,
  buildPayload,
  formatPlan,
  REQUIRED_CUTOFF,
  runUndo,
  runWrite,
  simulate,
  type Confirm,
  type HistoryDb,
  type HistoryPayload,
  type ImportResult,
  type UndoResult,
} from './write.ts'

const HOUSEHOLD = '00000000-0000-4000-8000-000000000001'
const BATCH = { id: 'history-0123456789ab', hash: 'f'.repeat(64) }

const record = (month: string, type: ImportRecord['type'], amountCents: number, extra: Partial<ImportRecord> = {}): ImportRecord => ({
  month,
  type,
  name: `Item ${type}`,
  amountCents,
  paid: true,
  source: `fake!${month}`,
  ...extra,
})

const statement = (month: string, card: string, cents: number) => record(month, 'card_statement', cents, { card, invoiceMonth: month })

const RECORDS: ImportRecord[] = [
  record('2025-01-01', 'business_revenue', 1000000),
  record('2025-01-01', 'business_cost', 100000, { isOwnerSalary: true }),
  record('2025-01-01', 'business_cost', 60000),
  record('2025-01-01', 'fixed', 200000),
  record('2025-01-01', 'other_outflow', 5000),
  record('2025-01-01', 'cash_spending', 8000, { name: 'Conserto Fictício' }),
  record('2025-01-01', 'personal_income', 20000),
  record('2025-03-01', 'business_cost', 70000, { isOwnerSalary: true }),
  record('2025-03-01', 'business_cost', 30000, { isOwnerSalary: true }),
  statement('2025-01-01', 'Cartão Velho', 50000),
  statement('2025-03-01', 'Cartão Novo', 30000),
  record('2024-12-01', 'savings_balance', 0),
  record('2025-01-01', 'savings_balance', 123400),
]

function appState(overrides: Partial<AppState> = {}): AppState {
  return {
    startMonth: REQUIRED_CUTOFF,
    accounts: [
      { id: 'checking-1', name: 'Conta corrente', type: 'checking', archived: false, isEmergencyFund: false, openingBalanceCents: 100000, closingDay: null, dueDay: null },
      { id: 'card-1', name: 'CARTÃO VELHO', type: 'card', archived: false, isEmergencyFund: false, openingBalanceCents: 0, closingDay: 25, dueDay: 5 },
      { id: 'fund-1', name: 'Reserva', type: 'savings', archived: false, isEmergencyFund: true, openingBalanceCents: 300000, closingDay: null, dueDay: null },
      { id: 'pj-1', name: 'Conta PJ', type: 'business', archived: false, isEmergencyFund: false, openingBalanceCents: 50000, closingDay: null, dueDay: null },
    ],
    movements: [
      { accountId: 'checking-1', amountCents: -4500, type: 'expense', invoiceMonth: null },
      { accountId: 'card-1', amountCents: -9900, type: 'expense', invoiceMonth: '2027-01-01' },
    ],
    importedRows: 0,
    ...overrides,
  }
}

const MAP = { cardDays: { 'cartão novo': { closingDay: 25, dueDay: 5 } } }

const build = (records = RECORDS, app = appState(), createAccounts = true) =>
  buildPayload({ records, app, householdId: HOUSEHOLD, batch: BATCH, map: MAP, createAccounts })

describe('buildPayload', () => {
  it('writes plan lines as done one-off entries, RETIRADA as an other outflow', () => {
    const { payload, problems } = build()
    expect(problems).toEqual([])
    expect(payload.entries).toEqual([
      { month: '2025-01-01', kind: 'business_revenue', name: 'Item business_revenue', amount_cents: 1000000 },
      { month: '2025-01-01', kind: 'business_cost', name: 'Item business_cost', amount_cents: 60000 },
      { month: '2025-01-01', kind: 'fixed', name: 'Item fixed', amount_cents: 200000 },
      { month: '2025-01-01', kind: 'other_outflow', name: 'Item other_outflow', amount_cents: 5000 },
      { month: '2025-01-01', kind: 'other_outflow', name: 'Conserto Fictício', amount_cents: 8000 },
      { month: '2025-01-01', kind: 'personal_income', name: 'Item personal_income', amount_cents: 20000 },
    ])
  })

  it('makes the owner salary one item ended before the cutoff, summing two rows and filling a gap with zero', () => {
    const { payload, plan } = build()
    expect(payload.owner_salary).toEqual({
      name: 'Pró-labore',
      start_month: '2025-01-01',
      end_month: '2025-03-01',
      months: [
        { month: '2025-01-01', amount_cents: 100000 },
        { month: '2025-02-01', amount_cents: 0 },
        { month: '2025-03-01', amount_cents: 100000 },
      ],
    })
    expect(plan.ownerSalary).toEqual({ start: '2025-01-01', end: '2025-03-01', filledWithZero: ['2025-02-01'], merged: ['2025-03-01'] })
  })

  it('dates each statement on its closing day, pays it on its due date and raises checking by the total', () => {
    const { payload } = build()
    expect(payload.statements).toEqual([
      { card: 'card-1', invoice_month: '2025-01-01', amount_cents: 50000, closing_date: '2024-12-25', due_date: '2025-01-05', description: 'Fatura CARTÃO VELHO jan/2025' },
      { card: 'new:card:1', invoice_month: '2025-03-01', amount_cents: 30000, closing_date: '2025-02-25', due_date: '2025-03-05', description: 'Fatura Cartão Novo mar/2025' },
    ])
    expect(payload.checking).toBe('checking-1')
    expect(payload.opening_deltas).toEqual({ 'checking-1': 80000 })
  })

  it('dates a statement that closed before the history starts in its first month', () => {
    const records = [statement('2024-01-01', 'Cartão Velho', 1000), statement('2024-02-01', 'Cartão Velho', 2000)]
    const { payload } = build(records)
    expect(payload.statements.map((s) => [s.invoice_month, s.closing_date, s.due_date])).toEqual([
      ['2024-01-01', '2024-01-01', '2024-01-05'],
      ['2024-02-01', '2024-01-25', '2024-02-05'],
    ])
    expect(simulate(payload, appState()).startMonthAfter).toBe('2024-01-01')
  })

  it('creates only the missing card, out of use with the map’s days, and keeps the existing accounts', () => {
    const { payload, plan } = build()
    expect(payload.new_accounts).toEqual([
      { ref: 'new:card:1', type: 'card', name: 'Cartão Novo', color: expect.any(String), closing_day: 25, due_day: 5, in_use: false, is_emergency_fund: false },
    ])
    expect(payload.emergency_fund).toBe('fund-1')
    expect(plan.rows).toEqual({ accounts: 1, month_entries: 6 + 3, recurring_items: 1, transactions: 6, account_balance_history: 2 })
    expect(plan.confirmation).toBe('IMPORTAR 3 MESES')
  })

  it('keeps month-end balances of zero', () => {
    expect(build().payload.balances).toEqual([
      { month: '2024-12-01', balance_cents: 0 },
      { month: '2025-01-01', balance_cents: 123400 },
    ])
  })

  it('carries the balances it was planned on and the batch identity', () => {
    const { payload } = build()
    expect(payload).toMatchObject({ household_id: HOUSEHOLD, batch_id: BATCH.id, source_hash: BATCH.hash, cutoff: '2026-12-01' })
    expect(payload.expected_balances).toEqual({ 'checking-1': 95500, 'card-1': -9900, 'fund-1': 300000, 'pj-1': 50000 })
  })

  it('creates the conta corrente and the emergency fund when missing', () => {
    const app = appState()
    app.accounts = app.accounts.filter((a) => a.type === 'card')
    const { payload, problems } = build(RECORDS, app)
    expect(problems).toEqual([])
    expect(payload.new_accounts.map((a) => [a.ref, a.type, a.is_emergency_fund, a.in_use])).toEqual([
      ['new:card:1', 'card', false, false],
      ['new:checking', 'checking', false, true],
      ['new:emergency-fund', 'savings', true, true],
    ])
    expect(payload.opening_deltas).toEqual({ 'new:checking': 80000 })
  })

  it('refuses: missing accounts without --create-accounts, a card without days, pending rows, an earlier batch, another cutoff', () => {
    expect(build(RECORDS, appState(), false).problems).toEqual(['card "Cartão Novo" is missing: create it with --create-accounts'])
    expect(buildPayload({ records: RECORDS, app: appState(), householdId: HOUSEHOLD, batch: BATCH, createAccounts: true }).problems).toEqual([
      'card "Cartão Novo" has no closing and due days in the map (cardDays)',
    ])
    expect(build([...RECORDS, record('2025-01-01', 'unclassified', 1, { pending: 'income-label' })]).problems).toEqual([
      '1 pending row(s): the map must cover every row',
    ])
    expect(build(RECORDS, appState({ importedRows: 3 })).problems).toEqual([
      'an earlier history batch is in the household (3 row(s)): run --undo <batch> first',
    ])
    expect(build(RECORDS, appState({ startMonth: '2026-11-01' })).problems[0]).toMatch(/first month with data is nov\/2026, not dez\/2026/)
    expect(build(RECORDS, appState({ startMonth: null })).problems[0]).toMatch(/first month with data is none/)
  })

  it('derives the batch id from the spreadsheet and the map', () => {
    const a = batchIdentity(Buffer.from('sheet'), '{"map":1}')
    expect(a.id).toMatch(/^history-[0-9a-f]{12}$/)
    expect(a.hash.startsWith(a.id.slice('history-'.length))).toBe(true)
    expect(batchIdentity(Buffer.from('sheet'), '{"map":2}').id).not.toBe(a.id)
  })
})

describe('simulate (the planned checks)', () => {
  it('passes for a well-built batch: balances identical, statements paid, nothing from the cutoff on', () => {
    const built = build()
    const sim = simulate(built.payload, appState())
    expect(sim.checks.filter((c) => !c.ok)).toEqual([])
    expect(sim.after).toEqual(sim.before)
    expect(sim.before['new:card:1']).toBe(0)
    expect(sim.startMonthAfter).toBe('2024-12-01') // the jan/2025 statement closed on 25/12/2024
  })

  it('fails when an opening change would move a balance', () => {
    const { payload } = build()
    const sim = simulate({ ...payload, opening_deltas: { 'checking-1': 79999 } }, appState())
    expect(sim.checks[0]).toMatchObject({ ok: false, detail: 'would change: checking-1' })
  })

  it('fails when a statement was already pre-loaded, or something lands on the cutoff', () => {
    const app = appState()
    app.movements.push({ accountId: 'card-1', amountCents: -1, type: 'preloaded_statement', invoiceMonth: '2025-01-01' })
    expect(simulate(build(RECORDS, app).payload, app).checks[1]).toMatchObject({ ok: false })
    const { payload } = build()
    const late = { ...payload, entries: [...payload.entries, { month: '2026-12-01', kind: 'fixed' as const, name: 'X', amount_cents: 1 }] }
    expect(simulate(late, appState()).checks[2]).toMatchObject({ ok: false, detail: 'dez/2026' })
  })

  it('prints the plan with amounts hidden on request', () => {
    const built = build()
    const text = formatPlan(built, simulate(built.payload, appState()), appState(), { redact: true })
    expect(text).toContain('card #2 (new) · closes 25, due 5 · out of use')
    expect(text).not.toContain('Cartão Novo')
    expect(text).not.toMatch(/R\$ \d/)
    expect(text).toContain('Ready. --write asks you to type: IMPORTAR 3 MESES')
  })
})

/**
 * The database contract of import_history_batch / undo_history_batch, in memory: the batch is
 * applied to a copy and kept only when every check passes, like the real function's transaction.
 */
class FakeDb implements HistoryDb {
  calls: string[] = []
  batch: { added: number; deltas: Record<string, number>; created: string[] } | null = null
  state: AppState
  constructor(state: AppState) {
    this.state = state
  }

  async readState() {
    return { exists: true, state: structuredClone(this.state) }
  }

  async importBatch(payload: HistoryPayload): Promise<ImportResult> {
    this.calls.push('import')
    const next = structuredClone(this.state)
    if (next.importedRows > 0) throw new Error('earlier_batch')
    if (next.startMonth !== payload.cutoff) throw new Error('cutoff_changed')
    const before = balancesOf(next)
    if (JSON.stringify(before) !== JSON.stringify(payload.expected_balances)) throw new Error('balances_changed_since_plan')
    const ids: Record<string, string> = {}
    for (const a of payload.new_accounts) {
      ids[a.ref] = `id-${a.ref}`
      before[ids[a.ref]!] = 0
      next.accounts.push({ id: ids[a.ref]!, name: a.name, type: a.type, archived: false, isEmergencyFund: a.is_emergency_fund, openingBalanceCents: 0, closingDay: a.closing_day, dueDay: a.due_day })
    }
    const id = (ref: string) => ids[ref] ?? ref
    for (const s of payload.statements) {
      next.movements.push(
        { accountId: id(s.card), amountCents: -s.amount_cents, type: 'preloaded_statement', invoiceMonth: s.invoice_month },
        { accountId: id(payload.checking!), amountCents: -s.amount_cents, type: 'transfer', invoiceMonth: null },
        { accountId: id(s.card), amountCents: s.amount_cents, type: 'transfer', invoiceMonth: s.invoice_month },
      )
    }
    for (const [ref, cents] of Object.entries(payload.opening_deltas)) next.accounts.find((a) => a.id === id(ref))!.openingBalanceCents += cents
    const after = balancesOf(next)
    if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error('balance_changed') // rolled back: `next` is dropped
    next.importedRows = payload.entries.length + payload.statements.length * 3
    this.state = next
    this.batch = {
      added: payload.statements.length * 3,
      deltas: Object.fromEntries(Object.entries(payload.opening_deltas).map(([ref, cents]) => [id(ref), cents])),
      created: Object.values(ids),
    }
    return { batch_id: payload.batch_id, counts: { transactions: payload.statements.length * 3 }, opening_deltas: payload.opening_deltas, balances_before: before, balances_after: after, start_month: '2024-12-01' }
  }

  async undoBatch(_household: string, batchId: string): Promise<UndoResult> {
    this.calls.push('undo')
    const before = balancesOf(this.state)
    const batch = this.batch!
    this.state.movements = this.state.movements.slice(0, this.state.movements.length - batch.added)
    for (const [account, cents] of Object.entries(batch.deltas)) this.state.accounts.find((a) => a.id === account)!.openingBalanceCents -= cents
    this.state.accounts = this.state.accounts.filter((a) => !batch.created.includes(a.id))
    this.state.importedRows = 0
    this.batch = null
    return { batch_id: batchId, counts: {}, balances_before: before, balances_after: balancesOf(this.state) }
  }
}

const yes: Confirm = async () => true
const no: Confirm = async () => false

function capture() {
  const lines: string[] = []
  return { lines, out: (line: string) => lines.push(line) }
}

describe('runWrite', () => {
  it('writes after the typed confirmation and reads every balance back unchanged', async () => {
    const db = new FakeDb(appState())
    const built = build()
    const { lines, out } = capture()
    const asked: string[] = []
    const confirm: Confirm = async (_q, expected) => (asked.push(expected), true)
    expect(await runWrite({ db, confirm, out }, built, simulate(built.payload, db.state))).toBe(0)
    expect(asked).toEqual(['IMPORTAR 3 MESES'])
    expect(db.calls).toEqual(['import'])
    expect(lines).toContain('Every balance is identical.')
    expect(balancesOf(db.state)['checking-1']).toBe(95500)
  })

  it('writes nothing without the confirmation (no terminal, or another phrase)', async () => {
    const db = new FakeDb(appState())
    const built = build()
    const { lines, out } = capture()
    expect(await runWrite({ db, confirm: no, out }, built, simulate(built.payload, db.state))).toBe(1)
    expect(db.calls).toEqual([])
    expect(lines).toEqual(['Not confirmed: nothing written.'])
  })

  it('never sends a batch with a problem or a failed planned check', async () => {
    const db = new FakeDb(appState())
    const refused = build(RECORDS, appState(), false)
    const { lines, out } = capture()
    expect(await runWrite({ db, confirm: yes, out }, refused, simulate(refused.payload, db.state))).toBe(1)
    const built = build()
    const tampered = { ...built, payload: { ...built.payload, opening_deltas: { 'checking-1': 1 } } }
    expect(await runWrite({ db, confirm: yes, out }, tampered, simulate(tampered.payload, db.state))).toBe(1)
    expect(db.calls).toEqual([])
    expect(lines).toEqual([
      'Nothing written: fix the problems above first.',
      'Nothing written: a planned check fails, so the database would roll the batch back.',
    ])
  })

  it('rolls everything back when the database finds a balance would change', async () => {
    const db = new FakeDb(appState())
    const before = structuredClone(db.state)
    const built = build()
    // A plan whose planned checks passed but whose payload no longer keeps the balances.
    const sim = simulate(built.payload, db.state)
    const broken = { ...built, payload: { ...built.payload, opening_deltas: { 'checking-1': 80001 } } }
    const { lines, out } = capture()
    expect(await runWrite({ db, confirm: yes, out }, broken, sim)).toBe(1)
    expect(db.calls).toEqual(['import'])
    expect(db.state).toEqual(before)
    expect(lines[0]).toBe('The database refused the batch and rolled everything back: balance_changed')
    expect(lines.at(-1)).toBe('Balances read again: unchanged. Nothing was written.')
  })
})

describe('runUndo', () => {
  it('removes the batch after DESFAZER <batch> and restores the accounts', async () => {
    const db = new FakeDb(appState())
    const built = build()
    await runWrite({ db, confirm: yes, out: () => {} }, built, simulate(built.payload, db.state))
    const asked: string[] = []
    const { lines, out } = capture()
    expect(await runUndo({ db, confirm: async (_q, e) => (asked.push(e), true), out }, HOUSEHOLD, BATCH.id)).toBe(0)
    expect(asked).toEqual([`DESFAZER ${BATCH.id}`])
    expect(db.state.accounts).toEqual(appState().accounts)
    expect(balancesOf(db.state)).toEqual(balancesOf(appState()))
    expect(lines).toContain('Every remaining balance is identical.')
  })

  it('removes nothing without the confirmation', async () => {
    const db = new FakeDb(appState())
    expect(await runUndo({ db, confirm: no, out: () => {} }, HOUSEHOLD, BATCH.id)).toBe(1)
    expect(db.calls).toEqual([])
  })
})

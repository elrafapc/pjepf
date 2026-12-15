// Test-only, in-memory stand-in for the Supabase query builder. It supports the subset that
// src/data/ uses (select/insert/update/upsert/delete, eq/is/in/gte/lt/lte/or filters, order, limit, single/maybeSingle),
// so data-layer tests can write and then read back, as against a real database.
// Not a full PostgREST emulation: no RLS, column lists are ignored, only upsert checks conflicts.

type Row = Record<string, unknown>
type Filter = (row: Row) => boolean
type Op = 'select' | 'insert' | 'update' | 'upsert' | 'delete'
type Result = { data: unknown; error: { message: string; code?: string } | null }

export type FakeCall = { table: string; op: Op; payload?: unknown; filters: string[] }

const CREATED_AT = '2026-01-01T00:00:00Z'

function compareValues(a: unknown, b: unknown): number {
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0
}

function parseOrFilter(expression: string): Filter {
  const parts = expression.split(',').map((clause): Filter => {
    const [column = '', op = '', ...rest] = clause.split('.')
    const value = rest.join('.')
    if (op === 'is' && value === 'null') return (row) => row[column] == null
    if (op === 'eq') return (row) => String(row[column]) === value
    if (op === 'gte') return (row) => row[column] != null && compareValues(row[column], value) >= 0
    if (op === 'lte') return (row) => row[column] != null && compareValues(row[column], value) <= 0
    throw new Error(`fakeSupabase: unsupported or() clause "${clause}"`)
  })
  return (row) => parts.some((test) => test(row))
}

export function createFakeSupabase(defaults: Record<string, Row> = {}) {
  const tables: Record<string, Row[]> = {}
  const calls: FakeCall[] = []
  let sequence = 0
  let pendingError: { message: string; table?: string; op?: Op; code?: string } | null = null

  const table = (name: string): Row[] => (tables[name] ??= [])
  const newRow = (name: string, values: Row): Row => ({
    id: `${name}-${++sequence}`,
    created_at: CREATED_AT,
    ...defaults[name],
    ...values,
  })

  class Query implements PromiseLike<Result> {
    private op: Op = 'select'
    private payload: unknown
    private conflict: string[] = []
    private filters: Filter[] = []
    private filterLog: string[] = []
    private orderBy: { column: string; ascending: boolean }[] = []
    private mode: 'many' | 'single' | 'maybe' = 'many'
    private max: number | undefined
    private offset = 0
    private returning = false

    constructor(private readonly name: string) {}

    select() {
      if (this.op === 'select') return this
      this.returning = true
      return this
    }
    insert(values: Row | Row[]) {
      this.op = 'insert'
      this.payload = values
      return this
    }
    update(values: Row) {
      this.op = 'update'
      this.payload = values
      return this
    }
    delete() {
      this.op = 'delete'
      return this
    }
    upsert(values: Row | Row[], options: { onConflict: string }) {
      this.op = 'upsert'
      this.payload = values
      this.conflict = options.onConflict.split(',').map((c) => c.trim())
      return this
    }
    eq(column: string, value: unknown) {
      this.filters.push((row) => row[column] === value)
      this.filterLog.push(`${column}=${String(value)}`)
      return this
    }
    is(column: string, value: null) {
      this.filters.push((row) => row[column] == value)
      this.filterLog.push(`${column} is ${String(value)}`)
      return this
    }
    in(column: string, values: readonly unknown[]) {
      this.filters.push((row) => values.includes(row[column]))
      this.filterLog.push(`${column} in (${values.map(String).join(',')})`)
      return this
    }
    gte(column: string, value: unknown) {
      this.filters.push((row) => row[column] != null && compareValues(row[column], value) >= 0)
      this.filterLog.push(`${column}>=${String(value)}`)
      return this
    }
    lt(column: string, value: unknown) {
      this.filters.push((row) => row[column] != null && compareValues(row[column], value) < 0)
      this.filterLog.push(`${column}<${String(value)}`)
      return this
    }
    lte(column: string, value: unknown) {
      this.filters.push((row) => row[column] != null && compareValues(row[column], value) <= 0)
      this.filterLog.push(`${column}<=${String(value)}`)
      return this
    }
    or(expression: string) {
      this.filters.push(parseOrFilter(expression))
      this.filterLog.push(`or(${expression})`)
      return this
    }
    order(column: string, options: { ascending?: boolean } = {}) {
      this.orderBy.push({ column, ascending: options.ascending ?? true })
      return this
    }
    limit(count: number) {
      this.max = count
      return this
    }
    /** Inclusive row positions, as PostgREST's range(). */
    range(from: number, to: number) {
      this.offset = from
      this.max = to - from + 1
      return this
    }
    single() {
      this.mode = 'single'
      return this
    }
    maybeSingle() {
      this.mode = 'maybe'
      return this
    }

    then<A = Result, B = never>(
      onFulfilled?: ((value: Result) => A | PromiseLike<A>) | null,
      onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
    ): PromiseLike<A | B> {
      return Promise.resolve(this.run()).then(onFulfilled, onRejected)
    }

    private run(): Result {
      calls.push({ table: this.name, op: this.op, payload: this.payload, filters: this.filterLog })
      const failure = pendingError
      if (failure && (!failure.table || failure.table === this.name) && (!failure.op || failure.op === this.op)) {
        pendingError = null
        return { data: null, error: { message: failure.message, ...(failure.code && { code: failure.code }) } }
      }
      const rows = this.execute()
      const copies = rows.map((row) => ({ ...row }))
      if (this.mode === 'many') return { data: this.op === 'select' || this.returning ? copies : null, error: null }
      if (copies.length === 1) return { data: copies[0], error: null }
      if (copies.length === 0 && this.mode === 'maybe') return { data: null, error: null }
      return { data: null, error: { message: `fakeSupabase: expected one row, got ${copies.length}` } }
    }

    private execute(): Row[] {
      const all = table(this.name)
      const matches = () => all.filter((row) => this.filters.every((test) => test(row)))
      switch (this.op) {
        case 'select': {
          const rows = matches()
          for (const { column, ascending } of [...this.orderBy].reverse()) {
            rows.sort((a, b) => compareValues(a[column], b[column]) * (ascending ? 1 : -1))
          }
          return this.max === undefined ? rows.slice(this.offset) : rows.slice(this.offset, this.offset + this.max)
        }
        case 'insert': {
          const values = Array.isArray(this.payload) ? (this.payload as Row[]) : [this.payload as Row]
          const rows = values.map((value) => newRow(this.name, value))
          all.push(...rows)
          return rows
        }
        case 'update': {
          const rows = matches()
          for (const row of rows) Object.assign(row, this.payload)
          return rows
        }
        case 'delete': {
          const rows = matches()
          tables[this.name] = all.filter((row) => !rows.includes(row))
          return rows
        }
        case 'upsert': {
          const values = Array.isArray(this.payload) ? (this.payload as Row[]) : [this.payload as Row]
          return values.map((value) => {
            const existing = all.find((row) => this.conflict.every((column) => row[column] === value[column]))
            if (existing) return Object.assign(existing, value)
            const row = newRow(this.name, value)
            all.push(row)
            return row
          })
        }
      }
    }
  }

  return {
    client: { from: (name: string) => new Query(name) },
    tables,
    calls,
    /** Inserts rows directly, filling ids, created_at and table defaults. Returns the stored rows. */
    seed(name: string, rows: Row[]): Row[] {
      const stored = rows.map((row) => newRow(name, row))
      table(name).push(...stored)
      return stored
    },
    /** Makes the next query (optionally only on this table/operation) resolve with this error (and Postgres code). */
    failNext(message: string, match: { table?: string; op?: Op; code?: string } = {}) {
      pendingError = { message, ...match }
    },
  }
}

export type FakeSupabase = ReturnType<typeof createFakeSupabase>

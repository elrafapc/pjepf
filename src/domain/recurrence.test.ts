import type { MonthEntryRow, RecurringAmountRow, RecurringItemRow } from '../data/types.ts'
import {
  buildMonth,
  currentAmount,
  type MonthEntryInput,
  type RecurringAmountInput,
  type RecurringItemInput,
} from './recurrence.ts'

// Fake values only.
function item(overrides: Partial<RecurringItemInput> = {}): RecurringItemInput {
  return {
    id: 'rent',
    kind: 'fixed',
    name: 'Aluguel',
    default_amount_cents: 100000,
    start_month: '2026-01-01',
    end_month: null,
    is_owner_salary: false,
    category_id: null,
    ...overrides,
  }
}

function change(from_month: string, amount_cents: number, recurring_item_id = 'rent'): RecurringAmountInput {
  return { recurring_item_id, from_month, amount_cents }
}

function entry(overrides: Partial<MonthEntryInput> = {}): MonthEntryInput {
  return {
    id: 'entry-1',
    month: '2026-03-01',
    recurring_item_id: 'rent',
    kind: 'fixed',
    name: null,
    amount_cents: null,
    status: 'pending',
    transaction_id: null,
    ...overrides,
  }
}

function amountIn(month: string, items: RecurringItemInput[], amounts: RecurringAmountInput[], entries: MonthEntryInput[]) {
  return buildMonth(month, items, amounts, entries).map((it) => it.amountCents)
}

describe('buildMonth — author (ADR-057)', () => {
  it('is who created the item, not who edited or paid its month; a one-off has its own', () => {
    const items = buildMonth(
      '2026-03-01',
      [item({ created_by: 'u1' })],
      [],
      [entry({ created_by: 'u2' }), entry({ id: 'one', recurring_item_id: null, name: 'Presente', amount_cents: 1, created_by: 'u2' })],
    )
    expect(items.map((it) => it.createdBy)).toEqual(['u1', 'u2'])
    expect(buildMonth('2026-03-01', [item({ created_by: null })], [], [])[0]).not.toHaveProperty('createdBy')
  })
})

describe('buildMonth — defaults', () => {
  it('uses the default amount with no changes or entries', () => {
    expect(buildMonth('2026-05-01', [item()], [], [])).toEqual([
      {
        month: '2026-05-01',
        recurringItemId: 'rent',
        entryId: null,
        kind: 'fixed',
        name: 'Aluguel',
        amountCents: 100000,
        amountSource: 'default',
        status: 'pending',
        transactionId: null,
        isOwnerSalary: false,
        categoryId: null,
        amountType: 'fixed',
        percent: null,
        base: null,
        budgetGroupId: null,
        debtId: null,
      },
    ])
  })

  it('carries kind, owner-salary flag and category from the item', () => {
    const [built] = buildMonth(
      '2026-05-01',
      [item({ kind: 'business_cost', is_owner_salary: true, category_id: 'cat-1' })],
      [],
      [],
    )
    expect(built).toMatchObject({ kind: 'business_cost', isOwnerSalary: true, categoryId: 'cat-1' })
  })

  it('returns an empty month with no items', () => {
    expect(buildMonth('2026-05-01', [], [], [])).toEqual([])
  })
})

describe('buildMonth — single-month override', () => {
  const items = [item()]
  const entries = [entry({ month: '2026-03-01', amount_cents: 120000 })]

  it('override in Mar applies to Mar', () => {
    const [mar] = buildMonth('2026-03-01', items, [], entries)
    expect(mar).toMatchObject({ amountCents: 120000, amountSource: 'entry', entryId: 'entry-1' })
  })

  it('override in Mar does not change Feb or Apr', () => {
    expect(amountIn('2026-02-01', items, [], entries)).toEqual([100000])
    expect(amountIn('2026-04-01', items, [], entries)).toEqual([100000])
  })

  it('entry beats an amount change in effect', () => {
    const [mar] = buildMonth('2026-03-01', items, [change('2026-02-01', 110000)], entries)
    expect(mar).toMatchObject({ amountCents: 120000, amountSource: 'entry' })
  })

  it('an override of zero is still an override', () => {
    expect(amountIn('2026-03-01', items, [], [entry({ amount_cents: 0 })])).toEqual([0])
  })

  it('entry without amount (e.g. only paid) keeps the current amount and takes its status', () => {
    const paid = entry({ status: 'done', transaction_id: 'tx-1' })
    const [mar] = buildMonth('2026-03-01', items, [change('2026-02-01', 110000)], [paid])
    expect(mar).toMatchObject({
      amountCents: 110000,
      amountSource: 'amount_change',
      status: 'done',
      transactionId: 'tx-1',
      entryId: 'entry-1',
    })
  })

  it('entry name overrides the item name for that month only', () => {
    const renamed = [entry({ name: 'Aluguel + condomínio' })]
    expect(buildMonth('2026-03-01', items, [], renamed)[0]?.name).toBe('Aluguel + condomínio')
    expect(buildMonth('2026-04-01', items, [], renamed)[0]?.name).toBe('Aluguel')
  })

  it("ignores another item's entry", () => {
    const other = entry({ recurring_item_id: 'gym', amount_cents: 5000 })
    expect(amountIn('2026-03-01', items, [], [other])).toEqual([100000])
  })
})

describe('buildMonth — change "from month X on"', () => {
  const items = [item()]
  const amounts = [change('2026-06-01', 130000)]

  it('change from Jun applies to Jun and later', () => {
    expect(buildMonth('2026-06-01', items, amounts, [])[0]).toMatchObject({
      amountCents: 130000,
      amountSource: 'amount_change',
    })
    expect(amountIn('2026-07-01', items, amounts, [])).toEqual([130000])
    expect(amountIn('2027-12-01', items, amounts, [])).toEqual([130000])
  })

  it('change from Jun does not apply to May', () => {
    expect(buildMonth('2026-05-01', items, amounts, [])[0]).toMatchObject({
      amountCents: 100000,
      amountSource: 'default',
    })
  })

  it('the latest change on or before the month wins, regardless of input order', () => {
    const several = [change('2026-09-01', 150000), change('2026-03-01', 110000), change('2026-06-01', 130000)]
    expect(amountIn('2026-02-01', items, several, [])).toEqual([100000])
    expect(amountIn('2026-04-01', items, several, [])).toEqual([110000])
    expect(amountIn('2026-08-01', items, several, [])).toEqual([130000])
    expect(amountIn('2026-09-01', items, several, [])).toEqual([150000])
  })

  it("ignores another item's changes", () => {
    expect(amountIn('2026-07-01', items, [change('2026-06-01', 9000, 'gym')], [])).toEqual([100000])
  })
})

describe('buildMonth — start and end', () => {
  const items = [item({ start_month: '2026-03-01', end_month: '2026-09-01' })]

  it('is hidden before the start month', () => {
    expect(buildMonth('2026-02-01', items, [], [])).toEqual([])
  })

  it('shows in the start and end months', () => {
    expect(amountIn('2026-03-01', items, [], [])).toEqual([100000])
    expect(amountIn('2026-09-01', items, [], [])).toEqual([100000])
  })

  it('ended in Sep is gone in Oct', () => {
    expect(buildMonth('2026-10-01', items, [], [])).toEqual([])
  })

  it('stays hidden outside its range even with an entry there', () => {
    const stray = entry({ month: '2026-10-01', amount_cents: 5000 })
    expect(buildMonth('2026-10-01', items, [], [stray])).toEqual([])
  })

  it('crosses the year boundary', () => {
    const open = [item({ start_month: '2026-11-01' })]
    expect(buildMonth('2026-10-01', open, [], [])).toEqual([])
    expect(amountIn('2027-01-01', open, [], [])).toEqual([100000])
  })
})

describe('buildMonth — one-offs', () => {
  const oneOff = entry({
    id: 'one-off-1',
    month: '2026-03-01',
    recurring_item_id: null,
    kind: 'other_outflow',
    name: 'Conserto do carro',
    amount_cents: 45000,
  })

  it('appears in its month, after the recurring items', () => {
    const built = buildMonth('2026-03-01', [item()], [], [oneOff])
    expect(built.map((it) => it.name)).toEqual(['Aluguel', 'Conserto do carro'])
    expect(built[1]).toEqual({
      month: '2026-03-01',
      recurringItemId: null,
      entryId: 'one-off-1',
      kind: 'other_outflow',
      name: 'Conserto do carro',
      amountCents: 45000,
      amountSource: 'one_off',
      status: 'pending',
      transactionId: null,
      isOwnerSalary: false,
      categoryId: null,
      amountType: 'fixed',
      percent: null,
      base: null,
      budgetGroupId: null,
      debtId: null,
    })
  })

  it('appears only in its month', () => {
    expect(buildMonth('2026-02-01', [], [], [oneOff])).toEqual([])
    expect(buildMonth('2026-04-01', [], [], [oneOff])).toEqual([])
  })

  it('keeps its status', () => {
    const received = { ...oneOff, kind: 'personal_income' as const, status: 'done' as const, transaction_id: 'tx-9' }
    expect(buildMonth('2026-03-01', [], [], [received])[0]).toMatchObject({ status: 'done', transactionId: 'tx-9' })
  })

  it('rejects a one-off without name or amount', () => {
    expect(() => buildMonth('2026-03-01', [], [], [{ ...oneOff, amount_cents: null }])).toThrow('one-off-1')
    expect(() => buildMonth('2026-03-01', [], [], [{ ...oneOff, name: null }])).toThrow('one-off-1')
  })
})

describe('buildMonth — editing one month never changes another', () => {
  it('only the edited month differs across a year', () => {
    const items = [item(), item({ id: 'gym', name: 'Academia', default_amount_cents: 10000 })]
    const amounts = [change('2026-06-01', 130000)]
    const before = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}-01`).map((m) =>
      buildMonth(m, items, amounts, []),
    )
    const edited = [entry({ month: '2026-08-01', amount_cents: 1 })]
    const after = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}-01`).map((m) =>
      buildMonth(m, items, amounts, edited),
    )
    after.forEach((month, i) => {
      if (i === 7) expect(month).not.toEqual(before[i])
      else expect(month).toEqual(before[i])
    })
  })
})

describe('buildMonth — input validation', () => {
  it('rejects an invalid month', () => {
    expect(() => buildMonth('2026-03-15', [item()], [], [])).toThrow('Invalid month')
  })
})

describe('currentAmount', () => {
  it('returns the default with no changes', () => {
    expect(currentAmount('2026-05-01', item(), [])).toEqual({ amountCents: 100000, source: 'default' })
  })

  it('returns the change in effect', () => {
    expect(currentAmount('2026-06-01', item(), [change('2026-06-01', 130000)])).toEqual({
      amountCents: 130000,
      source: 'amount_change',
    })
  })
})

describe('row compatibility', () => {
  it('accepts database rows as input', () => {
    const rowItem: RecurringItemRow = {
      ...item(),
      amount_type: 'fixed',
      percent: null,
      base: null,
      budget_group_id: null,
      debt_id: null,
      household_id: 'h',
      created_at: '2026-01-01T00:00:00Z',
    }
    const rowAmount: RecurringAmountRow = {
      ...change('2026-02-01', 110000),
      percent: null,
      id: 'a',
      household_id: 'h',
      created_at: '2026-01-01T00:00:00Z',
    }
    const rowEntry: MonthEntryRow = { ...entry(), budget_group_id: null, debt_id: null, household_id: 'h', created_at: '2026-01-01T00:00:00Z' }
    expect(amountIn('2026-03-01', [rowItem], [rowAmount], [rowEntry])).toEqual([110000])
  })
})

describe('salary flag (ADR-050)', () => {
  it('a salary item carries isSalary into the month; other items do not', () => {
    const salary = item({ id: 'salary', kind: 'personal_income', name: 'Salário', is_salary: true })
    const refund = item({ id: 'refund', kind: 'personal_income', name: 'Reembolso' })
    const [first, second] = buildMonth('2026-03-01', [salary, refund], [], [])
    expect(first?.isSalary).toBe(true)
    expect(second?.isSalary).toBeUndefined()
  })
})

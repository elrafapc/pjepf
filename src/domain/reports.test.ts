import { describe, expect, it } from 'vitest'
import { categorySpending, neverGroupedIds } from './reports.ts'

// Fake values only.
const MONTH = '2026-12-01'

type Row = Parameters<typeof categorySpending>[1]['statementTransactions'][number]

function row(overrides: Partial<Row>): Row {
  return {
    accountId: 'checking',
    type: 'expense',
    categoryId: 'market',
    monthEntryId: null,
    competenceMonth: MONTH,
    invoiceMonth: null,
    amountCents: -1_000,
    ...overrides,
  }
}

const card = (overrides: Partial<Row>) => row({ accountId: 'card', invoiceMonth: MONTH, ...overrides })

const input = {
  month: MONTH,
  checkingId: 'checking',
  monthTransactions: [
    row({ amountCents: -3_000 }),
    row({ amountCents: -2_000 }),
    row({ categoryId: 'pharmacy', amountCents: -1_500 }),
  ],
  statementTransactions: [
    card({ amountCents: -4_000, categoryId: 'leisure' }),
    // Third installment of a purchase made in October: counts where its statement is due.
    card({ amountCents: -2_500, competenceMonth: '2026-10-01' }),
  ],
}

describe('categorySpending', () => {
  it('"daily" adds the debit expenses per category, biggest first', () => {
    expect(categorySpending('daily', input)).toEqual([
      { categoryId: 'market', cents: 5_000 },
      { categoryId: 'pharmacy', cents: 1_500 },
    ])
  })

  it('"cards" counts each installment in its statement month', () => {
    expect(categorySpending('cards', input)).toEqual([
      { categoryId: 'leisure', cents: 4_000 },
      { categoryId: 'market', cents: 2_500 },
    ])
  })

  it('"all" adds both', () => {
    expect(categorySpending('all', input)).toEqual([
      { categoryId: 'market', cents: 7_500 },
      { categoryId: 'leisure', cents: 4_000 },
      { categoryId: 'pharmacy', cents: 1_500 },
    ])
  })

  it('leaves out fixed bills, statement payments, transfers, adjustments and pre-loaded statements', () => {
    expect(
      categorySpending('all', {
        ...input,
        monthTransactions: [
          row({ monthEntryId: 'rent' }), // fixed bill paid from the month
          row({ type: 'transfer', categoryId: null }), // statement payment or savings deposit
          row({ type: 'adjustment', categoryId: null }),
          row({ categoryId: null }), // business cost, no category
          row({ accountId: 'business' }),
          row({ competenceMonth: '2026-11-01' }),
        ],
        statementTransactions: [
          card({ type: 'transfer', categoryId: null, amountCents: 5_000 }),
          card({ type: 'adjustment', categoryId: null }),
          card({ type: 'preloaded_statement', categoryId: null }),
          card({ invoiceMonth: '2027-01-01' }),
        ],
      }),
    ).toEqual([])
  })

  it('keeps the top 6 and adds the others up', () => {
    const monthTransactions = Array.from({ length: 8 }, (_, i) =>
      row({ categoryId: `c${i + 1}`, amountCents: -(900 - i * 100) }),
    )
    const slices = categorySpending('daily', { ...input, monthTransactions })
    expect(slices.map((s) => s.categoryId)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', null])
    expect(slices.at(-1)).toEqual({
      categoryId: null,
      cents: 300 + 200,
      grouped: [
        { categoryId: 'c7', cents: 300 },
        { categoryId: 'c8', cents: 200 },
      ],
    })
  })

  it('never groups a kept category: it takes one of the top places', () => {
    const monthTransactions = Array.from({ length: 8 }, (_, i) =>
      row({ categoryId: `c${i + 1}`, amountCents: -(900 - i * 100) }),
    )
    const slices = categorySpending('daily', { ...input, monthTransactions }, new Set(['c8']))
    expect(slices.map((s) => s.categoryId)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5', 'c8', null])
    expect(slices.at(-1)!.cents).toBe(400 + 300)
  })

  it('has no daily spending without a checking account', () => {
    expect(categorySpending('daily', { ...input, checkingId: null })).toEqual([])
  })
})

describe('neverGroupedIds', () => {
  it('picks the categories named "Outros", and only those', () => {
    const categories = [
      { id: 'a', name: 'Outros' },
      { id: 'b', name: ' outros ' },
      { id: 'c', name: 'Outros gastos' },
      { id: 'd', name: 'Lazer' },
    ]
    expect([...neverGroupedIds(categories)]).toEqual(['a', 'b'])
  })
})

import { describe, expect, it } from 'vitest'
import {
  averageMonths,
  buildSavingsReport,
  categoryTransactions,
  isNecessity,
  monthTotals,
  type NecessityCategory,
  type NecessityTransaction,
} from './necessity.ts'

// Fake values only, in cents.
const CHECK = 'a-check'
const CARD = 'a-card'
const BOX = 'a-box'
const PJ = 'a-pj'

let seq = 0
function tx(overrides: Partial<NecessityTransaction & { date: string }>): NecessityTransaction & { date: string; id: string } {
  seq += 1
  return {
    id: `t${seq}`,
    accountId: CHECK,
    type: 'expense',
    categoryId: 'c-food',
    monthEntryId: null,
    competenceMonth: '2026-06-01',
    invoiceMonth: null,
    amountCents: -10_000,
    date: '2026-06-10',
    ...overrides,
  }
}

const categories: NecessityCategory[] = [
  { id: 'c-food', name: 'Mercado', necessity: 'essential' },
  { id: 'c-fun', name: 'Lazer', necessity: 'superfluous' },
  { id: 'c-subs', name: 'Assinaturas', necessity: 'superfluous' },
  { id: 'c-misc', name: 'Diversos', necessity: 'unclassified' },
]

const base = { checkingId: CHECK, cardIds: [CARD], categories }

describe('averageMonths', () => {
  it('takes the latest 3 closed months strictly before the month, whatever their gaps', () => {
    const closed = ['2026-01-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01', '2026-08-01']
    expect(averageMonths(closed, '2026-06-01')).toEqual(['2026-05-01', '2026-04-01', '2026-03-01'])
  })

  it('has none before the first closed month', () => {
    expect(averageMonths(['2026-06-01'], '2026-06-01')).toEqual([])
  })
})

describe('spending definition (the same as Relatórios → Ano)', () => {
  it('counts daily expenses by competence month and card purchases by statement month', () => {
    const totals = monthTotals(
      [
        tx({ amountCents: -10_000 }),
        // purchase made in May, statement due in June
        tx({ accountId: CARD, competenceMonth: '2026-05-01', invoiceMonth: '2026-06-01', amountCents: -5_000 }),
        // purchase made in June, statement due in July: not June's
        tx({ accountId: CARD, competenceMonth: '2026-06-01', invoiceMonth: '2026-07-01', amountCents: -7_000 }),
      ],
      '2026-06-01',
      CHECK,
      [CARD],
    )
    expect(totals.get('c-food')).toBe(15_000)
  })

  it('leaves out transfers, payments, adjustments, yields, pre-loaded statements, plan items and business costs', () => {
    const totals = monthTotals(
      [
        tx({ type: 'transfer', amountCents: -50_000 }),
        tx({ accountId: CARD, type: 'transfer', amountCents: 50_000, invoiceMonth: '2026-06-01' }),
        tx({ type: 'adjustment', amountCents: -1_000 }),
        tx({ accountId: BOX, type: 'yield', amountCents: 800 }),
        tx({ accountId: CARD, type: 'preloaded_statement', amountCents: -90_000, invoiceMonth: '2026-06-01' }),
        tx({ monthEntryId: 'e1', amountCents: -20_000 }), // a paid fixed item
        tx({ accountId: PJ, amountCents: -30_000 }), // a business cost
        tx({ categoryId: null, amountCents: -4_000 }),
      ],
      '2026-06-01',
      CHECK,
      [CARD],
    )
    expect([...totals]).toEqual([])
  })

  it('is empty without a checking account', () => {
    expect(monthTotals([tx({})], '2026-06-01', null, []).size).toBe(0)
  })
})

describe('buildSavingsReport', () => {
  const transactions = [
    tx({ categoryId: 'c-food', amountCents: -60_000 }),
    tx({ categoryId: 'c-fun', amountCents: -30_000 }),
    tx({ categoryId: 'c-subs', amountCents: -5_000 }),
    tx({ categoryId: 'c-misc', amountCents: -5_000 }),
    // Closed months: May and April.
    tx({ categoryId: 'c-fun', competenceMonth: '2026-05-01', amountCents: -20_000, date: '2026-05-10' }),
    tx({ categoryId: 'c-fun', competenceMonth: '2026-04-01', amountCents: -10_000, date: '2026-04-10' }),
    tx({ categoryId: 'c-subs', competenceMonth: '2026-04-01', amountCents: -4_000, date: '2026-04-10' }),
  ]
  const report = buildSavingsReport({ ...base, month: '2026-06-01', closedMonths: ['2026-04-01', '2026-05-01'], transactions })

  it('splits the month by necessity with shares', () => {
    expect(report.totalCents).toBe(100_000)
    expect(report.essential).toEqual({ cents: 60_000, share: 6000 })
    expect(report.superfluous).toEqual({ cents: 35_000, share: 3500 })
    expect(report.unclassified).toEqual({ cents: 5_000, share: 500 })
    expect(report.essential.cents + report.superfluous.cents + report.unclassified.cents).toBe(report.totalCents)
  })

  it('ranks superfluous categories with the average of the closed months and the variation', () => {
    expect(report.averagedMonths).toEqual(['2026-05-01', '2026-04-01'])
    expect(report.superfluousCategories).toEqual([
      // (20.000 + 10.000) / 2 = 15.000
      { categoryId: 'c-fun', name: 'Lazer', cents: 30_000, averageCents: 15_000, variationCents: 15_000 },
      // (0 + 4.000) / 2 = 2.000: a month with no spending counts as zero
      { categoryId: 'c-subs', name: 'Assinaturas', cents: 5_000, averageCents: 2_000, variationCents: 3_000 },
    ])
  })

  it('counts the unclassified categories that have spending', () => {
    expect(report.unclassifiedCount).toBe(1)
    expect(report.anyClassified).toBe(true)
  })

  it('has no average without a closed month before it', () => {
    const none = buildSavingsReport({ ...base, month: '2026-06-01', closedMonths: [], transactions })
    expect(none.superfluousCategories.map((row) => [row.averageCents, row.variationCents])).toEqual([
      [null, null],
      [null, null],
    ])
  })

  it('rounds the average half up to the cent', () => {
    const odd = buildSavingsReport({
      ...base,
      month: '2026-06-01',
      closedMonths: ['2026-03-01', '2026-04-01', '2026-05-01'],
      transactions: [
        tx({ categoryId: 'c-fun', amountCents: -100 }),
        tx({ categoryId: 'c-fun', competenceMonth: '2026-05-01', amountCents: -1, date: '2026-05-10' }),
      ],
    })
    // 1 cent over 3 months = 0,33… → 0
    expect(odd.superfluousCategories[0]?.averageCents).toBe(0)
  })

  it('says nothing is classified when every category is unclassified', () => {
    const empty = buildSavingsReport({
      ...base,
      month: '2026-06-01',
      closedMonths: [],
      transactions,
      categories: categories.map((c) => ({ ...c, necessity: 'unclassified' as const })),
    })
    expect(empty.anyClassified).toBe(false)
    expect(empty.unclassified.cents).toBe(100_000)
    expect(empty.unclassifiedCount).toBe(4)
  })

  it('treats a category that no longer exists as unclassified', () => {
    const gone = buildSavingsReport({ ...base, month: '2026-06-01', closedMonths: [], transactions: [tx({ categoryId: 'c-gone' })] })
    expect(gone.unclassified.cents).toBe(10_000)
  })

  it('has zero shares in a month without spending', () => {
    const quiet = buildSavingsReport({ ...base, month: '2026-07-01', closedMonths: [], transactions })
    expect(quiet.totalCents).toBe(0)
    expect(quiet.essential.share).toBeNull()
  })
})

describe('categoryTransactions', () => {
  it("lists the month's spending in one category, newest first", () => {
    const rows = [
      tx({ categoryId: 'c-fun', date: '2026-06-03', amountCents: -1_000 }),
      tx({ categoryId: 'c-fun', date: '2026-06-20', amountCents: -2_000 }),
      tx({ categoryId: 'c-food', date: '2026-06-25' }),
      tx({ categoryId: 'c-fun', competenceMonth: '2026-05-01', date: '2026-05-25' }),
    ]
    const list = categoryTransactions(rows, '2026-06-01', 'c-fun', CHECK, [CARD])
    expect(list.map((t) => t.date)).toEqual(['2026-06-20', '2026-06-03'])
  })
})

describe('isNecessity', () => {
  it('accepts the three values only', () => {
    expect(['essential', 'superfluous', 'unclassified'].every(isNecessity)).toBe(true)
    expect(isNecessity('maybe')).toBe(false)
  })
})

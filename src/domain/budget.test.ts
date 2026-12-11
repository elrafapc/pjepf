import { describe, expect, it } from 'vitest'
import {
  activeGroups,
  allocateAll,
  allocatedCents,
  buildBudget,
  cardsDue,
  completeGroup,
  coverGaps,
  formatValueShare,
  hundredthNumber,
  shareHundredths,
  defaultItemGroupId,
  formatShare,
  hasDefault,
  hasGaps,
  itemGroupId,
  parseTenthPercent,
  plannedGap,
  savingsTransferred,
  sendToSavings,
  shareOf,
  tenthNumber,
  totalShare,
  type BudgetGroup,
  type BudgetInput,
  type BudgetItem,
  type MonthValue,
} from './budget.ts'

// Fake values only.
const MONTH = '2026-12-01'

function item(overrides: Partial<BudgetItem>): BudgetItem {
  return { kind: 'fixed', amountCents: 0, status: 'pending', isOwnerSalary: false, budgetGroupId: null, ...overrides }
}

/** Items whose planned personal income is exactly baseCents. */
function income(baseCents: number): BudgetItem[] {
  return [item({ kind: 'business_revenue', amountCents: baseCents })]
}

function group(overrides: Partial<BudgetGroup> & Pick<BudgetGroup, 'id' | 'name' | 'kind'>): BudgetGroup {
  return { defaultValue: { type: 'percent', value: 0 }, sort: 0, archived: false, ...overrides }
}

// A household that set its own defaults (fake values; new households start at zero, 0014).
const FIXOS = group({ id: 'g-fixos', name: 'Fixos', kind: 'items', defaultValue: { type: 'percent', value: 3060 }, sort: 1 })
const CARTOES = group({ id: 'g-cartoes', name: 'Cartões', kind: 'cards', defaultValue: { type: 'percent', value: 1260 }, sort: 2 })
const DIA = group({ id: 'g-dia', name: 'Dia a dia', kind: 'daily', defaultValue: { type: 'amount', value: 600_000 }, sort: 3 })
const POUPANCA = group({ id: 'g-poupanca', name: 'Poupança', kind: 'savings', defaultValue: { type: 'percent', value: 3520 }, sort: 4 })
const OUTROS = group({ id: 'g-outros', name: 'Outros', kind: 'items', defaultValue: { type: 'percent', value: 0 }, sort: 5 })
const GROUPS = [FIXOS, CARTOES, DIA, POUPANCA, OUTROS]

function input(overrides: Partial<BudgetInput> = {}): BudgetInput {
  return {
    groups: GROUPS,
    monthValues: [],
    items: income(1_000_000),
    dailySpentCents: 0,
    cards: { totalCents: 0, paidCents: 0 },
    savingsTransferredCents: 0,
    ...overrides,
  }
}

const allocations = (budget: ReturnType<typeof buildBudget>) =>
  Object.fromEntries(budget.rows.map((row) => [row.group.name, row.allocatedCents]))

describe('one-decimal percents', () => {
  it('parses at most one decimal, 0 to 100', () => {
    expect(parseTenthPercent('30,6')).toBe(3060)
    expect(parseTenthPercent('30')).toBe(3000)
    expect(parseTenthPercent('12.5%')).toBe(1250)
    expect(parseTenthPercent('0')).toBe(0)
    expect(parseTenthPercent('100')).toBe(10_000)
    expect(parseTenthPercent('30,')).toBe(3000)
    expect(parseTenthPercent('30,65')).toBeNull()
    expect(parseTenthPercent('100,1')).toBeNull()
    expect(parseTenthPercent('-5')).toBeNull()
    expect(parseTenthPercent('')).toBeNull()
  })

  it('shares round half up to one decimal', () => {
    // 6.000,00 of 27.814,10 = 21,57…% → 21,6%
    expect(shareOf(600_000, 2_781_410)).toBe(2160)
    expect(shareOf(1005, 10_000)).toBe(1010)
    expect(shareOf(1004, 10_000)).toBe(1000)
    expect(shareOf(500, 0)).toBe(0)
    expect(tenthNumber(2160)).toBe('21,6')
    expect(formatShare(3000)).toBe('30,0%')
    expect(formatShare(10_000)).toBe('100,0%')
  })

  it('the total shows 100,0% only when it adds up to the cent', () => {
    expect(totalShare(1_000_000, 1_000_000)).toBe(10_000)
    expect(totalShare(999_600, 1_000_000)).toBe(9990)
    expect(totalShare(1_000_400, 1_000_000)).toBe(10_010)
    expect(totalShare(990_000, 1_000_000)).toBe(9900)
    expect(totalShare(5, 0)).toBe(0)
  })
})

describe('allocatedCents', () => {
  it('a % follows the base; an amount stays the same', () => {
    expect(allocatedCents(FIXOS.defaultValue, 1_000_000)).toBe(306_000)
    expect(allocatedCents(FIXOS.defaultValue, 2_000_000)).toBe(612_000)
    expect(allocatedCents(DIA.defaultValue, 1_000_000)).toBe(600_000)
    expect(allocatedCents(DIA.defaultValue, 2_000_000)).toBe(600_000)
    expect(allocatedCents(FIXOS.defaultValue, -50_000)).toBe(0)
  })
})

describe('cardsDue', () => {
  const tx = (accountId: string, amountCents: number, type = 'expense', invoiceMonth: string | null = MONTH) => ({
    accountId,
    amountCents,
    type,
    invoiceMonth,
  })

  it('adds the statements due in the month across the given cards', () => {
    const transactions = [
      tx('card-1', -30_000),
      tx('card-1', -20_000, 'preloaded_statement'),
      tx('card-1', 10_000, 'transfer'),
      tx('card-2', -15_000),
      tx('card-2', -99_000, 'expense', '2027-01-01'),
      tx('card-archived', -50_000),
    ]
    expect(cardsDue(transactions, ['card-1', 'card-2'], MONTH)).toEqual({
      totalCents: 65_000,
      paidCents: 10_000,
      remainingCents: 55_000,
    })
  })

  it('is zero without cards', () => {
    expect(cardsDue([], [], MONTH)).toEqual({ totalCents: 0, paidCents: 0, remainingCents: 0 })
  })
})

describe('savingsTransferred', () => {
  const tx = (accountId: string, type: string, amountCents: number, competenceMonth = MONTH) => ({
    accountId,
    type,
    amountCents,
    competenceMonth,
  })

  it('counts deposits into savings boxes in the month only', () => {
    const transactions = [
      tx('box-1', 'transfer', 50_000),
      tx('checking-1', 'transfer', -50_000),
      tx('box-2', 'transfer', 20_000),
      tx('box-1', 'yield', 1_000),
      tx('box-1', 'withdrawal', -5_000),
      tx('box-1', 'transfer', 70_000, '2026-11-01'),
      tx('checking-1', 'transfer', 5_000),
    ]
    expect(savingsTransferred(transactions, ['box-1', 'box-2'], MONTH)).toBe(70_000)
  })
})

describe('buildBudget', () => {
  it('base R$ 27.814,10: defaults, sem destino 7,85, then "Mandar para a Poupança" closes at 100,0%', () => {
    const budget = buildBudget(input({ items: income(2_781_410) }))
    expect(allocations(budget)).toEqual({
      Fixos: 851_111,
      Cartões: 350_458,
      'Dia a dia': 600_000,
      Poupança: 979_056,
      Outros: 0,
    })
    expect(budget.unallocatedCents).toBe(785)
    expect(budget.complete).toBe(false)
    expect(formatShare(budget.totalShare)).toBe('99,9%')

    const values = sendToSavings(budget)
    const after = buildBudget(input({ items: income(2_781_410), monthValues: values }))
    expect(allocations(after).Poupança).toBe(979_841)
    expect(after.unallocatedCents).toBe(0)
    expect(after.complete).toBe(true)
    expect(formatShare(after.totalShare)).toBe('100,0%')
    // Poupança is above its default now, the others unchanged.
    expect(after.rows.find((row) => row.group.kind === 'savings')).toMatchObject({ belowTarget: false, differsFromDefault: true })
    expect(after.rows.find((row) => row.group.id === 'g-fixos')).toMatchObject({ allocatedCents: 851_111, differsFromDefault: false })
  })

  it('base R$ 28.539,55: Dia a dia stays 6.000,00 while % groups follow the base', () => {
    const budget = buildBudget(input({ items: income(2_853_955) }))
    expect(allocations(budget)['Dia a dia']).toBe(600_000)
    expect(allocations(budget).Fixos).toBe(873_310)
    expect(budget.envelopeCents).toBe(600_000)
  })

  it('Dia a dia is the envelope: planned = its amount, paid = daily spending, a month value changes it', () => {
    const budget = buildBudget(
      input({ dailySpentCents: 250_000, monthValues: [{ groupId: 'g-dia', value: { type: 'amount', value: 450_000 } }] }),
    )
    const daily = budget.rows.find((row) => row.group.kind === 'daily')!
    expect(budget.envelopeCents).toBe(450_000)
    expect(daily).toMatchObject({ allocatedCents: 450_000, plannedCents: 450_000, paidCents: 250_000, leftoverCents: 0 })
    expect(daily.differsFromDefault).toBe(true)
    expect(budget.hasOwnValues).toBe(true)
  })

  it('a % month value with the same allocation as the default does not differ', () => {
    const budget = buildBudget(input({ monthValues: [{ groupId: 'g-fixos', value: { type: 'amount', value: 306_000 } }] }))
    expect(budget.rows[0]).toMatchObject({ own: true, differsFromDefault: false, share: 3060 })
  })

  it('items groups plan their items; null or archived groups fall back to the kind default', () => {
    const escola = group({ id: 'g-escola', name: 'Escola', kind: 'items', defaultValue: { type: 'percent', value: 500 }, sort: 6 })
    const velho = group({ id: 'g-velho', name: 'Velho', kind: 'items', sort: 7, archived: true })
    const budget = buildBudget(
      input({
        groups: [...GROUPS, escola, velho],
        items: [
          ...income(1_000_000),
          item({ kind: 'fixed', amountCents: 120_000, status: 'done' }),
          item({ kind: 'fixed', amountCents: 30_000, budgetGroupId: 'g-escola' }),
          item({ kind: 'other_outflow', amountCents: 20_000, budgetGroupId: 'g-escola', status: 'done' }),
          item({ kind: 'other_outflow', amountCents: 9_000 }),
          item({ kind: 'other_outflow', amountCents: 1_000, budgetGroupId: 'g-velho' }),
          item({ kind: 'fixed', amountCents: 5_000, budgetGroupId: 'g-cartoes' }),
          item({ kind: 'personal_income', amountCents: 99_000 }),
        ],
      }),
    )
    const row = (id: string) => budget.rows.find((r) => r.group.id === id)!
    expect(row('g-fixos')).toMatchObject({ plannedCents: 125_000, paidCents: 120_000 })
    expect(row('g-escola')).toMatchObject({ allocatedCents: 50_000, plannedCents: 50_000, paidCents: 20_000, leftoverCents: 0 })
    expect(row('g-outros')).toMatchObject({ plannedCents: 10_000, over: true, leftoverCents: -10_000 })
    // The archived group is hidden and its items count in Outros.
    expect(budget.rows.map((r) => r.group.id)).not.toContain('g-velho')
  })

  it('an archived group is left out of the rows and the total, even with a month value', () => {
    const velho = group({ id: 'g-velho', name: 'Velho', kind: 'items', defaultValue: { type: 'percent', value: 1000 }, archived: true })
    const budget = buildBudget(input({ groups: [...GROUPS, velho], monthValues: [{ groupId: 'g-velho', value: { type: 'amount', value: 5 } }] }))
    expect(budget.rows).toHaveLength(5)
    expect(budget.totalAllocatedCents).toBe(306_000 + 126_000 + 600_000 + 352_000)
    expect(budget.hasOwnValues).toBe(false)
  })

  it('custom groups add to the total and sem destino', () => {
    const escola = group({ id: 'g-escola', name: 'Escola', kind: 'items', defaultValue: { type: 'amount', value: 16_000 }, sort: 6 })
    const budget = buildBudget(input({ groups: [...GROUPS, escola] }))
    // 306.000 + 126.000 + 600.000 + 352.000 + 16.000 = 1.400.000 > base 1.000.000
    expect(budget.totalAllocatedCents).toBe(1_400_000)
    expect(budget.unallocatedCents).toBe(-400_000)
    expect(formatShare(budget.totalShare)).toBe('140,0%')
    expect(budget.complete).toBe(false)
  })

  it('cards plan the statements due; savings plan their allocation and pay the deposits', () => {
    const budget = buildBudget(
      input({ cards: { totalCents: 150_000, paidCents: 40_000 }, savingsTransferredCents: 100_000 }),
    )
    expect(budget.rows.find((r) => r.group.kind === 'cards')).toMatchObject({
      allocatedCents: 126_000,
      plannedCents: 150_000,
      paidCents: 40_000,
      over: true,
    })
    expect(budget.rows.find((r) => r.group.kind === 'savings')).toMatchObject({
      allocatedCents: 352_000,
      plannedCents: 352_000,
      paidCents: 100_000,
    })
  })

  it('Poupança below its default is below target', () => {
    const budget = buildBudget(input({ monthValues: [{ groupId: 'g-poupanca', value: { type: 'percent', value: 3000 } }] }))
    expect(budget.rows.find((r) => r.group.kind === 'savings')).toMatchObject({ belowTarget: true, share: 3000, own: true })
  })

  it('economic balance = personal income − total planned', () => {
    const budget = buildBudget(
      input({
        items: [...income(1_000_000), item({ kind: 'fixed', amountCents: 200_000 })],
        cards: { totalCents: 100_000, paidCents: 0 },
      }),
    )
    // planned: Fixos 200.000 + Cartões 100.000 + Dia a dia 600.000 + Poupança 352.000 + Outros 0
    expect(budget.totalPlannedCents).toBe(1_252_000)
    expect(budget.economicBalanceCents).toBe(-252_000)
  })

  it('allocates nothing in % when the business lost money, and is never complete', () => {
    const budget = buildBudget(input({ items: [item({ kind: 'business_revenue', amountCents: 100 }), item({ kind: 'business_cost', amountCents: 500 })] }))
    expect(budget.rows.find((r) => r.group.id === 'g-fixos')?.allocatedCents).toBe(0)
    expect(budget.envelopeCents).toBe(600_000)
    expect(budget.complete).toBe(false)
  })
})

describe('a new household: every group at zero (migration 0014)', () => {
  // What 0014 seeds: the same five groups, 0% and R$ 0,00, no envelope and no savings target.
  const ZERO = [FIXOS, CARTOES, DIA, POUPANCA, OUTROS].map((g) => ({
    ...g,
    defaultValue: { type: g.defaultValue.type, value: 0 },
  }))
  const empty = (overrides: Partial<BudgetInput> = {}) => buildBudget(input({ groups: ZERO, items: [], ...overrides }))

  it('no entries: the plan is all zero and the economic balance is 0', () => {
    const budget = empty()
    expect(budget.rows.map((row) => row.allocatedCents)).toEqual([0, 0, 0, 0, 0])
    expect(budget.rows.map((row) => row.plannedCents)).toEqual([0, 0, 0, 0, 0])
    expect(budget.totalPlannedCents).toBe(0)
    expect(budget.economicBalanceCents).toBe(0)
    expect(budget.envelopeCents).toBe(0)
    expect(budget.complete).toBe(false)
  })

  it('no group has a default, so nothing is "(padrão …)" and Poupança has no target', () => {
    expect(ZERO.some(hasDefault)).toBe(false)
    const budget = empty({
      items: income(1_000_000),
      monthValues: [
        { groupId: 'g-fixos', value: { type: 'percent', value: 3000 } },
        { groupId: 'g-poupanca', value: { type: 'percent', value: 2000 } },
      ],
    })
    expect(budget.rows.some((row) => row.differsFromDefault)).toBe(false)
    expect(budget.rows.some((row) => row.belowTarget)).toBe(false)
  })

  it('economic balance = income − planned, with no envelope taken out', () => {
    expect(empty({ items: income(800_000) }).economicBalanceCents).toBe(800_000)
    const budget = empty({
      items: [...income(800_000), item({ kind: 'fixed', amountCents: 150_000 })],
      cards: { totalCents: 50_000, paidCents: 0 },
    })
    expect(budget.economicBalanceCents).toBe(600_000)
  })
})

describe('a household with its own defaults keeps them', () => {
  it('a month away from a set default still shows "(padrão …)" and the savings target', () => {
    expect(GROUPS.filter(hasDefault).map((g) => g.name)).toEqual(['Fixos', 'Cartões', 'Dia a dia', 'Poupança'])
    const budget = buildBudget(
      input({
        monthValues: [
          { groupId: 'g-fixos', value: { type: 'percent', value: 3200 } },
          { groupId: 'g-poupanca', value: { type: 'percent', value: 3000 } },
          { groupId: 'g-outros', value: { type: 'percent', value: 100 } },
        ],
      }),
    )
    const row = (id: string) => budget.rows.find((r) => r.group.id === id)!
    expect(row('g-fixos').differsFromDefault).toBe(true)
    expect(row('g-poupanca')).toMatchObject({ differsFromDefault: true, belowTarget: true })
    // Outros was left at 0%: no default to compare with.
    expect(row('g-outros').differsFromDefault).toBe(false)
    expect(budget.envelopeCents).toBe(600_000)
  })
})

describe('coverGaps', () => {
  const short = () =>
    buildBudget(
      input({
        items: [...income(1_000_000), item({ kind: 'fixed', amountCents: 400_000 })],
        cards: { totalCents: 150_000, paidCents: 0 },
      }),
    )

  it('raises each short group to exactly its planned amount and takes it from Poupança', () => {
    const budget = short()
    expect(hasGaps(budget)).toBe(true)
    const after = buildBudget(
      input({
        items: [...income(1_000_000), item({ kind: 'fixed', amountCents: 400_000 })],
        cards: { totalCents: 150_000, paidCents: 0 },
        monthValues: coverGaps(budget),
      }),
    )
    expect(allocations(after)).toMatchObject({ Fixos: 400_000, Cartões: 150_000, Poupança: 352_000 - 94_000 - 24_000 })
    expect(after.totalAllocatedCents).toBe(budget.totalAllocatedCents)
    expect(after.rows.every((row) => !row.over)).toBe(true)
    expect(hasGaps(after)).toBe(false)
  })

  it('never takes Poupança below 0', () => {
    const budget = buildBudget(
      input({
        items: [...income(1_000_000), item({ kind: 'fixed', amountCents: 900_000 })],
        monthValues: [{ groupId: 'g-poupanca', value: { type: 'amount', value: 100_000 } }],
      }),
    )
    const values = coverGaps(budget)
    expect(values.find((v) => v.groupId === 'g-poupanca')?.value).toEqual({ type: 'amount', value: 0 })
    expect(values.find((v) => v.groupId === 'g-fixos')?.value).toEqual({ type: 'amount', value: 900_000 })
  })
})

describe('sendToSavings', () => {
  it('changes nothing when there is nothing left', () => {
    const budget = buildBudget(input())
    // 1.384.000 allocated of 1.000.000: over, nothing to send.
    expect(sendToSavings(budget)).toEqual(budget.rows.map((row) => ({ groupId: row.group.id, value: row.value })))
  })

  it('adds the sem destino amount to Poupança as an amount', () => {
    // Base 2.000.000 with Dia a dia at 300.000: 612.000 + 252.000 + 300.000 + 704.000 = 1.868.000
    const values: MonthValue[] = [{ groupId: 'g-dia', value: { type: 'amount', value: 300_000 } }]
    const under = buildBudget(input({ items: income(2_000_000), monthValues: values }))
    expect(under.unallocatedCents).toBe(132_000)
    const sent = sendToSavings(under)
    expect(sent.find((v) => v.groupId === 'g-poupanca')?.value).toEqual({ type: 'amount', value: 704_000 + 132_000 })
    expect(buildBudget(input({ items: income(2_000_000), monthValues: sent })).complete).toBe(true)
  })
})

describe('closing on the base to the cent (ADR-043)', () => {
  const dia = (cents: number): MonthValue => ({ groupId: 'g-dia', value: { type: 'amount', value: cents } })
  const pct = (groupId: string, basisPoints: number): MonthValue => ({ groupId, value: { type: 'percent', value: basisPoints } })

  it('an R$ group shows its share with two decimals; typed percents keep one', () => {
    // 6.000,00 of 28.544,25 = 21,0200…%
    expect(shareHundredths(600_000, 2_854_425)).toBe(2102)
    expect(hundredthNumber(2102)).toBe('21,02')
    expect(hundredthNumber(1500)).toBe('15,00')
    expect(hundredthNumber(5)).toBe('0,05')
    expect(formatValueShare({ type: 'amount', value: 600_000 }, 2102)).toBe('21,02%')
    expect(formatValueShare({ type: 'percent', value: 3060 }, 3060)).toBe('30,6%')
    const budget = buildBudget(input({ items: income(2_854_425) }))
    expect(budget.rows.find((row) => row.group.kind === 'daily')!.share).toBe(2102)
  })

  it('an R$ group with round % groups never closes by % alone; the check is in cents', () => {
    // Base 28.544,25: Dia a dia 6.000,00 (21,02%) + Fixos 30% + Cartões 12% + Poupança 37% + Outros 0%
    const budget = buildBudget(
      input({
        items: income(2_854_425),
        monthValues: [pct('g-fixos', 3000), pct('g-cartoes', 1200), dia(600_000), pct('g-poupanca', 3700), pct('g-outros', 0)],
      }),
    )
    // 856.327,5→856.328 + 342.531 + 600.000 + 1.056.137,25→1.056.137 = 2.854.996
    expect(budget.totalAllocatedCents).toBe(2_854_996)
    expect(budget.unallocatedCents).toBe(-571)
    expect(budget.complete).toBe(false)
  })

  it('"Completar" gives a group what the base leaves after the others, and the month closes', () => {
    const before = buildBudget(
      input({
        items: income(2_854_425),
        monthValues: [pct('g-fixos', 3000), pct('g-cartoes', 1200), dia(600_000), pct('g-poupanca', 3700), pct('g-outros', 0)],
      }),
    )
    const values = completeGroup(before, 'g-poupanca')
    expect(values.find((entry) => entry.groupId === 'g-poupanca')!.value).toEqual({ type: 'amount', value: 1_055_566 })
    const after = buildBudget(input({ items: income(2_854_425), monthValues: values }))
    expect(after.complete).toBe(true)
    expect(after.unallocatedCents).toBe(0)
    expect(formatShare(after.totalShare)).toBe('100,0%')

    // Also fills what is left over, and never goes below 0.
    const under = buildBudget(input({ items: income(1_000_000), monthValues: [pct('g-fixos', 1000)] }))
    expect(completeGroup(under, 'g-poupanca').find((entry) => entry.groupId === 'g-poupanca')!.value.value).toBe(
      1_000_000 - 100_000 - 126_000 - 600_000,
    )
    const over = buildBudget(input({ items: income(1_000_000), monthValues: [pct('g-fixos', 10_000)] }))
    expect(completeGroup(over, 'g-poupanca').find((entry) => entry.groupId === 'g-poupanca')!.value.value).toBe(0)
    expect(completeGroup(over, 'missing')).toEqual(budgetValues(over))
  })

  it('percents that add up to 100% close on the base even when each one rounds up', () => {
    // 50% + 50% of R$ 100,01 = 50,005 each → 50,01 + 50,01 = 100,02 without the remainder rule.
    const half = { type: 'percent', value: 5000 } as const
    // The cent comes off the largest percent (the first on a tie)…
    expect(allocateAll([half, half], 10_001)).toEqual([5000, 5001])
    // …or off the preferred group when it is a percent; an amount never moves.
    expect(allocateAll([half, half], 10_001, 1)).toEqual([5001, 5000])
    expect(allocateAll([{ type: 'percent', value: 3333 }, { type: 'percent', value: 3333 }, { type: 'percent', value: 3334 }], 10_001)).toEqual([
      3333, 3333, 3335,
    ])
    expect(allocateAll([half, { type: 'amount', value: 5000 }, { type: 'percent', value: 0 }], 10_000)).toEqual([5000, 5000, 0])
    // Not adding up to 100%: plain rounding, the gap stays visible.
    expect(allocateAll([half, { type: 'percent', value: 4990 }], 10_001)).toEqual([5001, 4990])
    expect(allocateAll([half, half], 0)).toEqual([0, 0])

    // In a month, the remainder lands on Poupança, which does not read as "differs" or "below target".
    const groups = [
      group({ id: 'a', name: 'Fixos', kind: 'items', defaultValue: { type: 'percent', value: 5000 }, sort: 1 }),
      group({ id: 'p', name: 'Poupança', kind: 'savings', defaultValue: { type: 'percent', value: 5000 }, sort: 2 }),
    ]
    const budget = buildBudget(input({ groups, items: income(10_001) }))
    expect(allocations(budget)).toEqual({ Fixos: 5001, Poupança: 5000 })
    expect(budget.complete).toBe(true)
    const savings = budget.rows[1]!
    expect(savings.differsFromDefault).toBe(false)
    expect(savings.belowTarget).toBe(false)
  })
})

function budgetValues(budget: ReturnType<typeof buildBudget>): MonthValue[] {
  return budget.rows.map((row) => ({ groupId: row.group.id, value: row.value }))
}

describe('plannedGap', () => {
  it('says what planned asks for and how many points are missing or spare', () => {
    expect(plannedGap({ plannedCents: 400_000, allocatedCents: 306_000 }, 1_000_000)).toEqual({
      plannedShare: 4000,
      points: 940,
      short: true,
    })
    expect(plannedGap({ plannedCents: 286_000, allocatedCents: 306_000 }, 1_000_000)).toEqual({
      plannedShare: 2860,
      points: 200,
      short: false,
    })
  })
})

describe('item groups', () => {
  it('fixed → the first items group; other outflows → Outros, else the last items group', () => {
    expect(defaultItemGroupId('fixed', GROUPS)).toBe('g-fixos')
    expect(defaultItemGroupId('other_outflow', GROUPS)).toBe('g-outros')
    const renamed = [FIXOS, { ...OUTROS, name: 'Diversos' }, group({ id: 'g-escola', name: 'Escola', kind: 'items', sort: 9 })]
    expect(defaultItemGroupId('other_outflow', renamed)).toBe('g-escola')
    expect(defaultItemGroupId('fixed', [CARTOES, DIA])).toBeNull()
  })

  it('an item keeps its own active items group, otherwise the default', () => {
    expect(itemGroupId({ kind: 'other_outflow', budgetGroupId: 'g-fixos' }, GROUPS)).toBe('g-fixos')
    expect(itemGroupId({ kind: 'other_outflow', budgetGroupId: 'g-cartoes' }, GROUPS)).toBe('g-outros')
    expect(itemGroupId({ kind: 'fixed', budgetGroupId: 'missing' }, GROUPS)).toBe('g-fixos')
  })

  it('active groups are sorted and exclude archived ones', () => {
    const list = activeGroups([OUTROS, { ...FIXOS, archived: true }, CARTOES])
    expect(list.map((g) => g.id)).toEqual(['g-cartoes', 'g-outros'])
  })
})

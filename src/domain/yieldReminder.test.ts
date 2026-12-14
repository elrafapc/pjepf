import { describe, expect, it } from 'vitest'
import { savingsTransferred } from './budget.ts'
import { isDailySpending } from './daily.ts'
import { boxesDueForYield, lastYieldDates, yieldWindowStart } from './yieldReminder.ts'

// Fake values only.
const box = (id: string, extra: object = {}) => ({ id, type: 'savings', ...extra })

describe('boxesDueForYield', () => {
  const boxes = [box('a'), box('b'), box('still', { noYield: true }), { id: 'checking', type: 'checking' }]
  const due = (today: string, date: string) => boxesDueForYield(boxes, [{ accountId: 'a', date }], today).map((entry) => entry.id)

  it('comes back 7 days after a yield', () => {
    expect(due('2026-12-14', '2026-12-08')).toEqual(['b'])
    expect(due('2026-12-15', '2026-12-08')).toEqual(['b', 'a'])
    expect(yieldWindowStart('2027-01-03')).toBe('2026-12-28')
  })

  it('never lists a box that "não rende" or another account', () => {
    expect(boxesDueForYield(boxes, [], '2026-12-14').map((entry) => entry.id)).toEqual(['a', 'b'])
  })
})

describe('the stalest box comes first', () => {
  it('by its last yield, else by the day it was opened', () => {
    const boxes = [
      box('recent', { openingDate: '2026-01-01' }),
      box('new', { openingDate: '2026-11-30' }),
      box('old', { openingDate: '2026-01-01' }),
    ]
    const yields = [
      { accountId: 'recent', date: '2026-12-01' },
      { accountId: 'old', date: '2026-10-05' },
      { accountId: 'old', date: '2026-09-01' },
    ]
    expect(boxesDueForYield(boxes, yields, '2026-12-14').map((entry) => entry.id)).toEqual(['old', 'new', 'recent'])
    expect(lastYieldDates(yields).get('old')).toBe('2026-10-05')
    expect(lastYieldDates(yields).has('new')).toBe(false)
  })
})

describe('a yield is neither spending nor savings of the plan', () => {
  const entry = { accountId: 'box', type: 'yield' as const, categoryId: null, monthEntryId: null, competenceMonth: '2026-12-01', amountCents: 5_000 }

  it('does not count', () => {
    expect(isDailySpending(entry, 'box')).toBe(false)
    expect(savingsTransferred([entry], ['box'], '2026-12-01')).toBe(0)
    const loss = { ...entry, amountCents: -5_000 }
    expect(isDailySpending(loss, 'box')).toBe(false)
    expect(savingsTransferred([loss], ['box'], '2026-12-01')).toBe(0)
  })
})

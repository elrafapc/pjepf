import { describe, expect, it } from 'vitest'
import { filterFeedback, shortVersion } from './feedback.ts'

describe('filterFeedback', () => {
  const items = [
    { id: 1, type: 'bug', status: 'new' },
    { id: 2, type: 'suggestion', status: 'new' },
    { id: 3, type: 'bug', status: 'resolved' },
  ] as const
  const ids = (filter: Parameters<typeof filterFeedback>[1]) => filterFeedback(items, filter).map((item) => item.id)

  it('keeps the order and combines type and status', () => {
    expect(ids({ type: 'all', status: 'all' })).toEqual([1, 2, 3])
    expect(ids({ type: 'bug', status: 'all' })).toEqual([1, 3])
    expect(ids({ type: 'all', status: 'new' })).toEqual([1, 2])
    expect(ids({ type: 'bug', status: 'new' })).toEqual([1])
    expect(ids({ type: 'suggestion', status: 'in_review' })).toEqual([])
  })
})

describe('shortVersion', () => {
  it('shortens a commit sha only', () => {
    expect(shortVersion('0123456789abcdef0123456789abcdef01234567')).toBe('0123456')
    expect(shortVersion('1765700000000')).toBe('1765700000000')
  })
})

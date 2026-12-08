import { describe, expect, it } from 'vitest'
import { centsFromInput, formatAmount } from './format.ts'

describe('formatAmount', () => {
  it('formats positives as BRL', () => {
    expect(formatAmount(123456)).toBe('R$ 1.234,56')
  })

  it('uses a minus sign for negatives', () => {
    expect(formatAmount(-8500)).toBe('−R$ 85,00')
  })
})

describe('centsFromInput', () => {
  it('reads only digits as cents', () => {
    expect(centsFromInput('R$ 1.234,567')).toBe(1234567)
    expect(centsFromInput('R$ 0,005')).toBe(5)
  })

  it('returns 0 when there are no digits', () => {
    expect(centsFromInput('R$ ')).toBe(0)
  })

  it('ignores digits past the 13-digit cap', () => {
    expect(centsFromInput('12345678901234')).toBe(1234567890123)
  })
})

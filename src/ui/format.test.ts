import { describe, expect, it } from 'vitest'
import { centsFromInput, formatAmount, pressKey } from './format.ts'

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

describe('pressKey', () => {
  it('shifts digits in from the right, adds 00 and erases', () => {
    expect(pressKey(0, '1')).toBe(1)
    expect(pressKey(123, '4')).toBe(1234)
    expect(pressKey(12, '00')).toBe(1200)
    expect(pressKey(1234, 'backspace')).toBe(123)
    expect(pressKey(0, 'backspace')).toBe(0)
  })

  it('stops at the largest amount', () => {
    expect(pressKey(9_999_999_999, '1')).toBe(9_999_999_999)
    expect(pressKey(999_999_999, '00')).toBe(999_999_999)
  })
})

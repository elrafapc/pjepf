import { formatBRL, parseBRL, roundHalfUp } from './money.ts'

describe('parseBRL', () => {
  it.each([
    ['1.234,56', 123456],
    ['R$ 1.234,56', 123456],
    ['R$\u00a01.234,56', 123456],
    ['R$1.234,56', 123456],
    ['  1.234,56  ', 123456],
    ['1234,56', 123456],
    ['1.234.567,89', 123456789],
    ['10', 1000],
    ['0,5', 50],
    ['0,05', 5],
    [',99', 99],
    ['12,', 1200],
    ['0', 0],
  ])('parses %j → %i', (input, cents) => {
    expect(parseBRL(input)).toBe(cents)
  })

  it.each([
    ['-1.234,56', -123456],
    ['-R$ 1.234,56', -123456],
    ['R$ -1.234,56', -123456],
    ['-0,01', -1],
  ])('parses negative %j → %i', (input, cents) => {
    expect(parseBRL(input)).toBe(cents)
  })

  it('returns 0, not -0, for a negative zero', () => {
    expect(Object.is(parseBRL('-0,00'), 0)).toBe(true)
  })

  it.each([
    ['1,235', 124],
    ['1,234', 123],
    ['0,005', 1],
    ['0,0049', 0],
    ['-1,235', -124],
  ])('rounds extra decimals half up: %j → %i', (input, cents) => {
    expect(parseBRL(input)).toBe(cents)
  })

  it.each(['', '   ', 'abc', 'R$', '-', '1.23,45', '1,234.56', '12.34', '1,2,3', '--5', '- R$ -5', '1 234,56'])(
    'rejects %j',
    (input) => {
      expect(() => parseBRL(input)).toThrow('Invalid BRL amount')
    },
  )

  it('rejects amounts beyond the safe integer range', () => {
    expect(() => parseBRL('999999999999999999,00')).toThrow(RangeError)
  })
})

describe('formatBRL', () => {
  it.each([
    [123456, 'R$ 1.234,56'],
    [0, 'R$ 0,00'],
    [5, 'R$ 0,05'],
    [100, 'R$ 1,00'],
    [123456789, 'R$ 1.234.567,89'],
  ])('formats %i → %j', (cents, text) => {
    expect(formatBRL(cents)).toBe(text)
  })

  it('formats negatives', () => {
    expect(formatBRL(-123456)).toBe('-R$ 1.234,56')
  })

  it('uses a regular space after R$', () => {
    expect(formatBRL(100)).not.toContain('\u00a0')
  })

  it('round-trips with parseBRL', () => {
    for (const cents of [0, 1, 99, 123456, -123456, 100000000]) {
      expect(parseBRL(formatBRL(cents))).toBe(cents)
    }
  })

  it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects non-integer cents %d', (value) => {
    expect(() => formatBRL(value)).toThrow(RangeError)
  })
})

describe('roundHalfUp', () => {
  it.each([
    [2.5, 3],
    [2.4999, 2],
    [2.6, 3],
    [12345.5, 12346],
    [-2.5, -3],
    [-2.4, -2],
    [0, 0],
    [7, 7],
    [1.005 * 100, 101],
  ])('rounds %d → %i', (value, expected) => {
    expect(roundHalfUp(value)).toBe(expected)
  })

  it('returns 0, not -0, for small negatives', () => {
    expect(Object.is(roundHalfUp(-0.4), 0)).toBe(true)
  })

  it('rejects non-finite values', () => {
    expect(() => roundHalfUp(Number.NaN)).toThrow(RangeError)
  })
})

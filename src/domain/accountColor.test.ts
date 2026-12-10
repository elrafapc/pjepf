import { describe, expect, it } from 'vitest'
import { accountColor, CARD_COLOR_ORDER, defaultAccountColor, isAccountColor, itemAccountType } from './accountColor.ts'

describe('account colors', () => {
  it('defaults: business yellow, checking red, cards take the chart colors in turn', () => {
    expect(defaultAccountColor('business')).toBe('yellow')
    expect(defaultAccountColor('checking')).toBe('red')
    expect(defaultAccountColor('savings')).toBe('teal')
    expect(CARD_COLOR_ORDER.map((_, index) => defaultAccountColor('card', index))).toEqual(CARD_COLOR_ORDER)
    expect(defaultAccountColor('card', CARD_COLOR_ORDER.length)).toBe('blue')
  })

  it("uses the account's color, else the type default", () => {
    expect(accountColor({ color: 'indigo' }, 'checking')).toBe('indigo')
    expect(accountColor({ color: null }, 'checking')).toBe('red')
    expect(accountColor(undefined, 'business')).toBe('yellow')
  })

  it('knows the palette', () => {
    expect(isAccountColor('teal')).toBe(true)
    expect(isAccountColor('beige')).toBe(false)
    expect(isAccountColor(null)).toBe(false)
  })

  it('sends business items to the business account and the rest to checking', () => {
    expect(itemAccountType('business_revenue')).toBe('business')
    expect(itemAccountType('business_cost')).toBe('business')
    for (const kind of ['personal_income', 'fixed', 'other_outflow'] as const) expect(itemAccountType(kind)).toBe('checking')
  })
})

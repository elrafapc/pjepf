// Account colors (ADR-041). Pure. Every account (checking, business, savings box, card) has one of
// a fixed palette; the values live in design/tokens.json as --account-<name> and -soft. A color is
// only decoration: whatever it marks is also named in text.

import type { ItemKind } from './recurrence.ts'

export const ACCOUNT_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'indigo',
  'purple',
  'pink',
  'gray',
] as const

export type AccountColor = (typeof ACCOUNT_COLORS)[number]

/** What a screen area is tinted with: an account's color, the brand (Plano) or none (Cartões). */
export type Accent = AccountColor | 'pine' | 'neutral'

export type ColorAccountType = 'checking' | 'savings' | 'card' | 'business'

/** New cards take these in turn: the chart colors cards had before accounts had a color. */
export const CARD_COLOR_ORDER: readonly AccountColor[] = ['blue', 'pink', 'purple', 'orange', 'green', 'gray']

const DEFAULTS: Record<ColorAccountType, AccountColor> = {
  business: 'yellow',
  checking: 'red',
  savings: 'teal',
  card: 'blue',
}

export function isAccountColor(value: unknown): value is AccountColor {
  return (ACCOUNT_COLORS as readonly unknown[]).includes(value)
}

/** The default of a new account; cardCount = cards the household already has. */
export function defaultAccountColor(type: ColorAccountType, cardCount = 0): AccountColor {
  return type === 'card' ? CARD_COLOR_ORDER[cardCount % CARD_COLOR_ORDER.length]! : DEFAULTS[type]
}

/** The account's color, or its type's default when it has none (or does not exist yet). */
export function accountColor(account: { color?: AccountColor | null } | null | undefined, type: ColorAccountType): AccountColor {
  return account?.color ?? DEFAULTS[type]
}

/** Which account an item's money moves through: the business account or checking (ADR-031). */
export function itemAccountType(kind: ItemKind): 'business' | 'checking' {
  return kind === 'business_revenue' || kind === 'business_cost' ? 'business' : 'checking'
}

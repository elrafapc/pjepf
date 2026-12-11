// @vitest-environment node
// "+ Gasto" must fit a 375×667 phone without scrolling the page (ADR-044). jsdom does no layout,
// so this guards the CSS rules that make it fit and adds up the fixed parts against the height.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../src/ui/ui.css', import.meta.url), 'utf8')

/** The declarations of the first rule with exactly this selector. */
function rule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(css)
  if (!match) throw new Error(`No rule for ${selector}`)
  return match[1]
}

const px = (selector, property) => Number(new RegExp(`${property}: (\\d+)px`).exec(rule(selector))?.[1])

describe('"+ Gasto" layout', () => {
  it('is as tall as the dynamic viewport and does not scroll itself', () => {
    expect(rule('.sheet.sheet--fit')).toContain('height: 100dvh;')
    expect(rule('.sheet.sheet--fit')).toContain('max-height: 100dvh;')
    expect(rule('.sheet.sheet--fit')).toContain('overflow: hidden;')
  })

  it('scrolls only the middle', () => {
    expect(rule('.quick-expense__middle')).toContain('overflow-y: auto;')
    expect(rule('.quick-expense__middle')).toContain('min-height: 0;')
    expect(rule('.quick-expense__top,\n.quick-expense__bottom')).toContain('flex: none;')
  })

  it('leaves room for the fields at 667px, with compact keys', () => {
    const key = px('.keypad__key', 'min-height')
    expect(key).toBe(44)
    const header = 8 + 48 + 4 // sheet padding, title row, its margin
    const top = 44 + 44 // amount, context line as a button
    const bottom = 4 * key + 3 * 4 + 8 + 48 // keypad, gap, save buttons
    const gapsAndPadding = 2 * 8 + 12
    const path = px('.breadcrumb__link,\n.breadcrumb__back', 'min-height')
    expect(rule('.sheet--fit > .breadcrumb')).toContain('flex-wrap: nowrap;')
    expect(667 - header - path - top - bottom - gapsAndPadding).toBeGreaterThanOrEqual(150)
  })
})

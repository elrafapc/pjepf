// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// jsdom applies no stylesheet and Vitest empties CSS imports, so the rules are read from disk.
const css = readFileSync(new URL('../src/ui/ui.css', import.meta.url), 'utf8')
const tokens = readFileSync(new URL('../src/ui/tokens.css', import.meta.url), 'utf8')

/** The declarations of the rule with exactly this selector. */
const rule = (selector) => css.split(`\n${selector} {\n`)[1]?.split('}')[0] ?? ''

describe('button group styles', () => {
  it('separates buttons by 12px, also between wrapped lines', () => {
    expect(rule('.button-group')).toContain('display: flex;')
    expect(rule('.button-group')).toContain('flex-wrap: wrap;')
    expect(rule('.button-group')).toContain('gap: var(--space-3);')
    expect(tokens).toContain('--space-3: 12px;')
  })

  it('keeps every button at least 44px tall', () => {
    expect(Number(/min-height: (\d+)px/.exec(rule('.button-group > .btn'))?.[1])).toBeGreaterThanOrEqual(44)
  })
})

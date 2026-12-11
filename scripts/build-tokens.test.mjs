import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ACCOUNT_COLORS } from '../src/domain/accountColor.ts'
import { CSS_PATH, TEXT_PAIRS, buildCss, colorOf, contrastRatio, readTokens } from './build-tokens.mjs'

const tokens = readTokens()
const css = buildCss(tokens)

describe('build-tokens', () => {
  it('committed src/ui/tokens.css matches design/tokens.json (run npm run tokens)', () => {
    expect(readFileSync(CSS_PATH, 'utf8')).toBe(css)
  })

  it('puts light colors on :root and dark colors under prefers-color-scheme', () => {
    const [light, dark] = css.split('@media (prefers-color-scheme: dark)')
    expect(light).toContain('--surface: #F5F3EE;')
    expect(light).toContain('--pine: #1E5B48;')
    expect(dark).toContain('--surface: #121614;')
    expect(dark).toContain('--pine: #6FC3A4;')
  })

  it('emits type classes, spacing and radius', () => {
    for (const name of ['amount-xl', 'title', 'heading', 'body', 'label', 'caption']) {
      expect(css).toContain(`.t-${name} {`)
    }
    expect(css).toContain('--text-amount-xl: 700 32px/36px var(--font-sans);')
    expect(css).toContain('--font-sans: "Manrope"')
    expect(css).toContain('--space-4: 16px;')
    expect(css).toContain('--space-8: 32px;')
    expect(css).toContain('--radius-md: 14px;')
  })

  it('computes WCAG contrast', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5)
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5)
  })

  it.each(['light', 'dark'].flatMap((theme) => TEXT_PAIRS.map(([fg, bg]) => [theme, fg, bg])))(
    '%s: %s on %s has contrast ≥ 4.5:1',
    (theme, fg, bg) => {
      const ratio = contrastRatio(colorOf(tokens, fg, theme), colorOf(tokens, bg, theme))
      expect(ratio).toBeGreaterThanOrEqual(4.5)
    },
  )
})

describe('no hardcoded hex colors outside tokens.css', () => {
  const srcDir = resolve(CSS_PATH, '../..')
  const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i

  function files(dir) {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? files(path) : [path]
    })
  }

  it('finds none in src/', () => {
    const offenders = files(srcDir)
      .filter((path) => /\.(tsx?|css)$/.test(path) && path !== CSS_PATH)
      .filter((path) => HEX.test(readFileSync(path, 'utf8')))
      .map((path) => relative(srcDir, path))
    expect(offenders).toEqual([])
  })
})

describe('account palette (ADR-041)', () => {
  const sql = readFileSync(resolve(CSS_PATH, '../../../supabase/migrations/0011_account_color.sql'), 'utf8')

  it('has 10 swatches, the same ones the app and the database accept', () => {
    expect(ACCOUNT_COLORS).toHaveLength(10)
    for (const name of ACCOUNT_COLORS) {
      expect(css).toContain(`--account-${name}: `)
      expect(css).toContain(`--account-${name}-soft: `)
      expect(sql).toContain(`'${name}'`)
    }
  })

  it.each(['light', 'dark'])('%s: strong values reach 3:1 on the surfaces, and ink reads on the soft ones', (theme) => {
    for (const name of ACCOUNT_COLORS) {
      for (const surface of ['surface', 'surface-raised']) {
        const ratio = contrastRatio(colorOf(tokens, `account-${name}`, theme), colorOf(tokens, surface, theme))
        expect(ratio, `${name} on ${surface}`).toBeGreaterThanOrEqual(3)
      }
      const text = contrastRatio(colorOf(tokens, 'ink', theme), colorOf(tokens, `account-${name}-soft`, theme))
      expect(text, `ink on ${name}-soft`).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('chart palette (ADR-037)', () => {
  const names = ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5', 'chart-6', 'chart-rest']

  it.each(['light', 'dark'])('every chart color reaches 3:1 on the %s surfaces', (theme) => {
    const tokens = readTokens()
    for (const name of names) {
      const ratio = contrastRatio(colorOf(tokens, name, theme), colorOf(tokens, 'surface-raised', theme))
      expect(ratio, name).toBeGreaterThanOrEqual(3)
    }
  })
})

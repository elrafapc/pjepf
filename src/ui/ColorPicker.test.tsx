import { fireEvent, render, screen, within } from '@testing-library/react'
// @ts-expect-error -- Node types are not part of the app's tsconfig
import { readFileSync } from 'node:fs'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error -- plain .mjs build script without types
import { buildCss, colorOf, readTokens } from '../../scripts/build-tokens.mjs'
import { ACCOUNT_COLORS, type AccountColor } from '../domain/accountColor.ts'
import { COLOR_NAMES } from './accentLabels.ts'
import { ColorPicker } from './ColorPicker.tsx'

const tokens = readTokens()
// Vitest empties CSS imports, so the stylesheet is read from disk.
const uiCss: string = readFileSync('src/ui/ui.css', 'utf8')
const [light, dark] = buildCss(tokens).split('@media (prefers-color-scheme: dark)') as [string, string]

function Picker() {
  const [color, setColor] = useState<AccountColor>('red')
  return <ColorPicker value={color} onChange={setColor} />
}

const swatch = (color: AccountColor) => screen.getByRole('button', { name: COLOR_NAMES[color] })
const circle = (color: AccountColor) => swatch(color).firstElementChild as HTMLElement

afterEach(() => document.head.querySelectorAll('style').forEach((style) => style.remove()))

describe('ColorPicker', () => {
  it.each(ACCOUNT_COLORS)('fills the %s circle with its token, defined in both themes', (color) => {
    render(<Picker />)
    const variable = `--account-${color}`
    expect(circle(color).style.background).toBe(`var(${variable})`)
    expect(light).toContain(`${variable}: ${colorOf(tokens, `account-${color}`, 'light')};`)
    expect(dark).toContain(`${variable}: ${colorOf(tokens, `account-${color}`, 'dark')};`)
  })

  // The bug this guards: another rule for the same class name squeezed every swatch to 10px.
  it('keeps 36px circles in 44px targets with the whole stylesheet applied', () => {
    const style = document.createElement('style')
    style.textContent = uiCss
    document.head.append(style)
    render(<Picker />)
    for (const color of ACCOUNT_COLORS) {
      const target = getComputedStyle(swatch(color))
      expect([target.width, target.height]).toEqual(['44px', '44px'])
      const dot = getComputedStyle(circle(color))
      expect([dot.width, dot.height]).toEqual(['36px', '36px'])
    }
  })

  it('moves the selection, the check and the written name', () => {
    render(<Picker />)
    expect(swatch('red')).toHaveAttribute('aria-pressed', 'true')
    expect(circle('red').querySelector('svg')).not.toBeNull()
    expect(screen.getByText('Cor escolhida: Vermelho')).toBeInTheDocument()

    fireEvent.click(swatch('teal'))
    expect(swatch('teal')).toHaveAttribute('aria-pressed', 'true')
    expect(swatch('red')).toHaveAttribute('aria-pressed', 'false')
    expect(circle('red').querySelector('svg')).toBeNull()
    expect(screen.getByText('Cor escolhida: Turquesa')).toBeInTheDocument()
    const pressed = within(screen.getByRole('group', { name: 'Cor' })).getAllByRole('button', { pressed: true })
    expect(pressed).toHaveLength(1)
  })
})

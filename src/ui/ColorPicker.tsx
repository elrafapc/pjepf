import { useId } from 'react'
import { ACCOUNT_COLORS, type AccountColor } from '../domain/accountColor.ts'
import { COLOR_NAMES } from './accentLabels.ts'
import { CheckIcon } from './icons.tsx'

type ColorPickerProps = {
  value: AccountColor
  onChange: (color: AccountColor) => void
}

const text = { label: 'Cor', chosen: (name: string) => `Cor escolhida: ${name}` }

/** The account palette as circles; the chosen one has a ring and a check, and its name written below. */
export function ColorPicker({ value, onChange }: ColorPickerProps) {
  const id = useId()
  return (
    <div className="field">
      <span id={id} className="field__label">
        {text.label}
      </span>
      <div role="group" aria-labelledby={id} className="color-swatches">
        {ACCOUNT_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            aria-pressed={value === color}
            aria-label={COLOR_NAMES[color]}
            className="color-swatch"
            onClick={() => onChange(color)}
          >
            <span className="color-swatch__circle" style={{ background: `var(--account-${color})` }}>
              {value === color && <CheckIcon size={20} />}
            </span>
          </button>
        ))}
      </div>
      <p className="field__help">{text.chosen(COLOR_NAMES[value])}</p>
    </div>
  )
}

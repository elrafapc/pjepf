// The 3-state classification of a category (ADR-059): Essencial / Supérfluo / Sem classificação.
// A radio group written out in words, so the choice never rests on color.

import type { Necessity } from '../domain/necessity.ts'
import { necessityLabels } from './necessityLabels.ts'

const ORDER: readonly Necessity[] = ['essential', 'superfluous', 'unclassified']

type NecessityControlProps = {
  /** The category's name, for the group's accessible name. */
  name: string
  value: Necessity
  onChange: (value: Necessity) => void
}

export function NecessityControl({ name, value, onChange }: NecessityControlProps) {
  return (
    <div role="radiogroup" aria-label={`Classificação de ${name}`} className="segmented necessity-control">
      {ORDER.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={option === value}
          className="segmented__option"
          onClick={() => option !== value && onChange(option)}
        >
          {necessityLabels[option]}
        </button>
      ))}
    </div>
  )
}

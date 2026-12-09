import { Money } from './Money.tsx'

export type DonutSlice = { key: string; cents: number; /** A chart color, e.g. "var(--chart-1)". */ color: string }

type DonutProps = {
  slices: readonly DonutSlice[]
  /** Written above the total in the center. */
  label: string
}

// A circle whose circumference is 100, so a slice's dash length is its percent.
const RADIUS = 100 / (2 * Math.PI)

/** Ring of slices with the total in the center. The legend belongs to the screen. */
export function Donut({ slices, label }: DonutProps) {
  const total = slices.reduce((sum, slice) => sum + slice.cents, 0)
  const lengths = slices.map((slice) => (total > 0 ? (slice.cents / total) * 100 : 0))
  return (
    <div className="donut">
      <svg viewBox="0 0 42 42" className="donut__ring" aria-hidden="true">
        <circle cx="21" cy="21" r={RADIUS} fill="none" stroke="var(--line)" strokeWidth="5" />
        {slices.map((slice, index) => (
          <circle
            key={slice.key}
            data-slice={slice.key}
            cx="21"
            cy="21"
            r={RADIUS}
            fill="none"
            stroke={slice.color}
            strokeWidth="5"
            strokeDasharray={`${lengths[index]} ${100 - lengths[index]!}`}
            strokeDashoffset={-lengths.slice(0, index).reduce((sum, length) => sum + length, 0)}
          />
        ))}
      </svg>
      <div className="donut__center">
        <span className="t-caption tone-neutral">{label}</span>
        <span className="donut__total">
          <Money cents={total} />
        </span>
      </div>
    </div>
  )
}

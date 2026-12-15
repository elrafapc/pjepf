import { useId } from 'react'
import { useMoneyText } from './useMoneyText.ts'

export type PairBar = {
  label: string
  /** First series, cents (e.g. income). */
  first: number
  /** Second series, cents (e.g. spending). */
  second: number
  /** A plan value, not what happened: drawn dashed and lighter, and its label says "previsto". */
  forecast?: boolean
  /** No data in this month: nothing is drawn and the label shows "—". */
  empty?: boolean
}

type PairBarsProps = {
  bars: readonly PairBar[]
  firstName: string
  secondName: string
  /** Chart colors, e.g. "var(--chart-1)". */
  firstColor: string
  secondColor: string
  /** What the chart shows; the amounts are added to it for screen readers. */
  label: string
  /** The word under a forecast month. */
  forecastLabel: string
}

// One slot per month, SLOT wide, so the labels (one flex cell per month) line up with the bars at any width.
const SLOT = 100
const BAR = 24
const PAIR_GAP = 4
const HEIGHT = 120

/**
 * Two bars per month on one scale. Never color alone: the first series is solid and the second is
 * hatched with an outline, the legend draws both, and every value is also written in the screen's
 * table and in this chart's text alternative.
 */
export function PairBars({ bars, firstName, secondName, firstColor, secondColor, label, forecastLabel }: PairBarsProps) {
  const money = useMoneyText()
  const hatch = useId().replace(/:/g, '')
  const max = Math.max(1, ...bars.flatMap((bar) => (bar.empty ? [] : [bar.first, bar.second])))
  const height = (cents: number) => (cents > 0 ? Math.max((cents / max) * HEIGHT, 2) : 0)
  const description = `${label}: ${bars
    .map((bar) =>
      bar.empty
        ? `${bar.label} sem dados`
        : `${bar.label}${bar.forecast ? ` (${forecastLabel})` : ''} ${firstName} ${money(bar.first)}, ${secondName} ${money(bar.second)}`,
    )
    .join('; ')}`

  return (
    <figure className="pair-bars">
      <div role="img" aria-label={description}>
        <svg viewBox={`0 0 ${bars.length * SLOT} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <defs>
            <pattern id={hatch} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="4" height="4" fill="var(--surface-raised)" />
              <line x1="0" y1="0" x2="0" y2="4" stroke={secondColor} strokeWidth="2" />
            </pattern>
          </defs>
          {bars.map((bar, index) => {
            if (bar.empty) {
              // A thin placeholder, so the month is still there.
              return <rect key={bar.label} x={index * SLOT + 30} y={HEIGHT - 2} width={SLOT - 60} height={2} rx="1" fill="var(--line)" />
            }
            const x = index * SLOT + (SLOT - (BAR * 2 + PAIR_GAP)) / 2
            const dash = bar.forecast ? '3 2' : undefined
            const opacity = bar.forecast ? 0.6 : 1
            return (
              <g key={bar.label} opacity={opacity}>
                <rect
                  x={x}
                  y={HEIGHT - height(bar.first)}
                  width={BAR}
                  height={height(bar.first)}
                  rx="2"
                  fill={firstColor}
                  stroke={firstColor}
                  vectorEffect="non-scaling-stroke"
                  strokeDasharray={dash}
                />
                <rect
                  x={x + BAR + PAIR_GAP}
                  y={HEIGHT - height(bar.second)}
                  width={BAR}
                  height={height(bar.second)}
                  rx="2"
                  fill={`url(#${hatch})`}
                  stroke={secondColor}
                  strokeWidth="1.5"
                  vectorEffect="non-scaling-stroke"
                  strokeDasharray={dash}
                />
              </g>
            )
          })}
        </svg>
        <div className="pair-bars__labels" aria-hidden="true">
          {bars.map((bar) => (
            <span key={bar.label}>
              {bar.label}
              <small>{bar.empty ? '—' : bar.forecast ? forecastLabel : ''}</small>
            </span>
          ))}
        </div>
      </div>
      <figcaption className="pair-bars__legend t-caption">
        <span className="pair-bars__key">
          <span className="pair-bars__swatch" style={{ background: firstColor }} aria-hidden="true" />
          {firstName}
        </span>
        <span className="pair-bars__key">
          <span
            className="pair-bars__swatch pair-bars__swatch--hatched"
            style={{ ['--hatch' as string]: secondColor }}
            aria-hidden="true"
          />
          {secondName}
        </span>
      </figcaption>
    </figure>
  )
}

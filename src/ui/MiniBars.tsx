import { useMoneyText } from './useMoneyText.ts'

type MiniBarsProps = {
  bars: readonly { label: string; cents: number }[]
  /** The value of a full-height bar, shared so charts can be compared. */
  max: number
  color: string
  /** What the chart shows; the amounts are added to it for screen readers. */
  label: string
}

const BAR = 20
const GAP = 6
const HEIGHT = 48

/** Small columns, one per month. */
export function MiniBars({ bars, max, color, label }: MiniBarsProps) {
  const money = useMoneyText()
  const description = `${label}: ${bars.map((bar) => `${bar.label} ${money(bar.cents)}`).join(', ')}`
  return (
    <div className="mini-bars" role="img" aria-label={description}>
      <svg viewBox={`0 0 ${bars.length * (BAR + GAP) - GAP} ${HEIGHT}`} preserveAspectRatio="none">
        {bars.map((bar, index) => {
          // An empty month still shows a sliver, so the month is not read as missing.
          const height = bar.cents > 0 && max > 0 ? Math.max((bar.cents / max) * HEIGHT, 3) : 3
          return (
            <rect
              key={bar.label}
              x={index * (BAR + GAP)}
              y={HEIGHT - height}
              width={BAR}
              height={height}
              rx="2"
              fill={bar.cents > 0 ? color : 'var(--line)'}
            />
          )
        })}
      </svg>
      <div className="mini-bars__labels" aria-hidden="true">
        {bars.map((bar) => (
          <span key={bar.label}>{bar.label}</span>
        ))}
      </div>
    </div>
  )
}

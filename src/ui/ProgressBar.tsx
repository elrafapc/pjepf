import { progressTone } from './progress.ts'

type ProgressBarProps = {
  value: number
  max: number
  label?: string
  /**
   * A target to reach (savings-box goal) instead of a limit: always pine, never brass/clay,
   * and "✓" once reached. The percent is rounded down so it never shows 100% early.
   */
  goal?: boolean
}

export function ProgressBar({ value, max, label, goal = false }: ProgressBarProps) {
  const ratio = max > 0 ? value / max : value > 0 ? Infinity : 0
  const tone = goal ? 'ok' : progressTone(ratio)
  const round = goal ? Math.floor : Math.round
  const percent = Number.isFinite(ratio) ? `${round(ratio * 100)}%` : '—'
  // Never color alone: overspend also carries the ▲ sign, a reached goal the ✓.
  const text = tone === 'over' ? `▲ ${percent}` : goal && ratio >= 1 ? `✓ ${percent}` : percent
  const width = `${Math.min(Math.max(ratio, 0), 1) * 100}%`

  return (
    <div className={`progress progress--${tone}`}>
      <div className="progress__head">
        {label && <span className="progress__label">{label}</span>}
        <span className="progress__value">{text}</span>
      </div>
      <div
        className="progress__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={percent}
        data-tone={tone}
      >
        <div className="progress__fill" style={{ width }} />
      </div>
    </div>
  )
}

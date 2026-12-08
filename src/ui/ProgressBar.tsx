import { progressTone } from './progress.ts'

type ProgressBarProps = {
  value: number
  max: number
  label?: string
}

export function ProgressBar({ value, max, label }: ProgressBarProps) {
  const ratio = max > 0 ? value / max : value > 0 ? Infinity : 0
  const tone = progressTone(ratio)
  const percent = Number.isFinite(ratio) ? `${Math.round(ratio * 100)}%` : '—'
  // Never color alone: overspend also carries the ▲ sign.
  const text = tone === 'over' ? `▲ ${percent}` : percent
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

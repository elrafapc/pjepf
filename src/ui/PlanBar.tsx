type PlanBarProps = {
  /** Cents. */
  paid: number
  planned: number
  allocated: number
  /** Chart color of an on-plan fill. */
  color: string
  label: string
}

/**
 * Fill = paid, tick = planned, end = allocated. brass when planned passes allocated, clay when paid
 * does; the screen writes the same in words.
 */
export function PlanBar({ paid, planned, allocated, color, label }: PlanBarProps) {
  const percent = (cents: number) =>
    allocated > 0 ? Math.min(Math.max(cents / allocated, 0), 1) * 100 : cents > 0 ? 100 : 0
  const tone = paid > allocated ? 'over' : planned > allocated ? 'warn' : 'ok'
  const fill = tone === 'over' ? 'var(--clay)' : tone === 'warn' ? 'var(--brass)' : color
  return (
    <div className="plan-bar" role="img" aria-label={label} data-tone={tone}>
      <svg className="plan-bar__track" aria-hidden="true">
        <rect className="plan-bar__paid" width={`${percent(paid)}%`} height="100%" fill={fill} />
      </svg>
      {planned > 0 && <span className="plan-bar__tick" style={{ left: `${percent(planned)}%` }} />}
    </div>
  )
}

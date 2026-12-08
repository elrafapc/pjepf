import { useId, type ReactNode } from 'react'
import type { BadgeTone } from './Badge.tsx'
import { formatAmount } from './format.ts'

type StatCardProps = {
  label: string
  /** Cents. */
  amount: number
  hint?: ReactNode
  hintTone?: BadgeTone
}

/** Label above the headline amount. Negative amounts turn clay and keep their minus sign. */
export function StatCard({ label, amount, hint, hintTone = 'neutral' }: StatCardProps) {
  const labelId = useId()
  return (
    <section className="card" aria-labelledby={labelId}>
      <h2 id={labelId} className="stat__label">
        {label}
      </h2>
      <p className={amount < 0 ? 'stat__amount stat__amount--negative' : 'stat__amount'}>{formatAmount(amount)}</p>
      {hint && <p className={`stat__hint tone-${hintTone}`}>{hint}</p>}
    </section>
  )
}

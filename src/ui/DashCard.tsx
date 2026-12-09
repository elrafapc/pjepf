import { useId, type ReactNode } from 'react'

type DashCardProps = {
  title: string
  aside?: ReactNode
  /** Shown right after the title (e.g. an InfoTip). */
  help?: ReactNode
  /** "dark" = ink background with surface text. */
  tone?: 'default' | 'dark'
  className?: string
  children: ReactNode
}

/** A block of Início. */
export function DashCard({ title, aside, help, tone = 'default', className, children }: DashCardProps) {
  const titleId = useId()
  const classes = ['dash-card', tone === 'dark' && 'dash-card--dark', className].filter(Boolean).join(' ')
  return (
    <section className={classes} aria-labelledby={titleId}>
      <header className="dash-card__header">
        <div className="dash-card__heading">
          <h2 id={titleId} className="dash-card__title">
            {title}
          </h2>
          {help}
        </div>
        {aside && <div className="dash-card__aside">{aside}</div>}
      </header>
      {children}
    </section>
  )
}

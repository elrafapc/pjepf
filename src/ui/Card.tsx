import { useId, type ReactNode } from 'react'

type CardProps = {
  title?: ReactNode
  aside?: ReactNode
  /** Shown right after the title, outside the heading (e.g. an InfoTip). */
  help?: ReactNode
  children: ReactNode
}

export function Card({ title, aside, help, children }: CardProps) {
  const titleId = useId()
  return (
    <section className="card" aria-labelledby={title ? titleId : undefined}>
      {(title || aside) && (
        <header className="card__header">
          {title && (
            <div className="card__heading">
              <h2 id={titleId} className="card__title">
                {title}
              </h2>
              {help}
            </div>
          )}
          {aside && <div className="card__aside">{aside}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

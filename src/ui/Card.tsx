import { useId, type ReactNode } from 'react'

type CardProps = {
  title?: ReactNode
  aside?: ReactNode
  children: ReactNode
}

export function Card({ title, aside, children }: CardProps) {
  const titleId = useId()
  return (
    <section className="card" aria-labelledby={title ? titleId : undefined}>
      {(title || aside) && (
        <header className="card__header">
          {title && (
            <h2 id={titleId} className="card__title">
              {title}
            </h2>
          )}
          {aside && <div className="card__aside">{aside}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

import { useId, type ReactNode } from 'react'
import type { Accent } from '../domain/accountColor.ts'

type CardProps = {
  title?: ReactNode
  aside?: ReactNode
  /** Shown right after the title, outside the heading (e.g. an InfoTip). */
  help?: ReactNode
  children: ReactNode
  /** Tops the card with a strip in an account's color (ADR-041). */
  accent?: Accent
}

export function Card({ title, aside, help, children, accent }: CardProps) {
  const titleId = useId()
  return (
    <section
      className={accent ? 'card card--accent' : 'card'}
      data-accent={accent}
      aria-labelledby={title ? titleId : undefined}
    >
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

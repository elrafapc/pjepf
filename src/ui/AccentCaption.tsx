import type { Accent } from '../domain/accountColor.ts'

/** Where money moves: the account's color for the strip, and always the words. */
export type MoneyContext = { accent: Accent; caption: string }

/** A 4px strip in the account's color over a caption saying where the money goes (ADR-041). */
export function AccentCaption({ accent, caption, sticky = false }: MoneyContext & { sticky?: boolean }) {
  return (
    <div className={sticky ? 'accent-caption accent-caption--sticky' : 'accent-caption'} data-accent={accent}>
      <p className="accent-caption__text">{caption}</p>
    </div>
  )
}

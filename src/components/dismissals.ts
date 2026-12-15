import { createContext, useContext } from 'react'

export type Dismissals = {
  has: (id: string) => boolean
  /** Hides right away; saved for the user. */
  add: (id: string) => void
  /** Hides a notice of "Pendências" for a week, or until its `count` (if it has one) grows. */
  snooze: (noticeId: string, count?: number) => void
  isSnoozed: (noticeId: string, count?: number) => boolean
}

/**
 * What the signed-in user dismissed. Null outside the provider and until it loads, so a hint
 * already dismissed never flashes on screen.
 */
export const DismissalsContext = createContext<Dismissals | null>(null)

export function useDismissals(): Dismissals | null {
  return useContext(DismissalsContext)
}

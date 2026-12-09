import { createContext, useContext } from 'react'

/** Places of the desktop top bar a screen may fill (with a portal). */
export type HeaderSlots = { month: HTMLElement | null; aside: HTMLElement | null }

export const HeaderSlotsContext = createContext<HeaderSlots | null>(null)

/** Null = there is no top bar (phone, or outside the shell): render in the page instead. */
export function useHeaderSlots(): HeaderSlots | null {
  return useContext(HeaderSlotsContext)
}

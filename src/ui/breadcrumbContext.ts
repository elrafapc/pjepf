import { createContext, useContext, useEffect } from 'react'
import type { Crumb, Origin } from '../domain/breadcrumbs.ts'

export type Breadcrumbs = {
  /** The screen's own trail, Início first. */
  crumbs: Crumb[]
  /** Set when a hint or a first step brought the user here. */
  origin: Origin | null
  /** A detail screen says what it is showing (a card's or debt's name). */
  setName: (name: string | null) => void
}

/** Provided by the AppShell; null outside it (nothing to show). */
export const BreadcrumbContext = createContext<Breadcrumbs | null>(null)

export function useBreadcrumbs(): Breadcrumbs | null {
  return useContext(BreadcrumbContext)
}

/** Names the last crumb of a detail screen once its data is loaded. */
export function useCrumbName(name: string | undefined): void {
  const setName = useContext(BreadcrumbContext)?.setName
  useEffect(() => {
    if (!setName || !name) return
    setName(name)
    return () => setName(null)
  }, [setName, name])
}

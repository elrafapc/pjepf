import { createContext, useContext, useEffect, useState } from 'react'
import { getAccess, type HouseholdAccess } from '../data/access.ts'
import { useRetry } from './useRetry.ts'

/**
 * The signed-in user's household access (ADR-054): undefined while asking; null without a
 * household or on a failure (logged and asked again). A failed check never shows the expired
 * screen: the database refuses the writes anyway.
 */
export function useAccessStatus(userId: string): HouseholdAccess | null | undefined {
  const [loaded, setLoaded] = useState<{ userId: string; access: HouseholdAccess | null; failed: boolean } | null>(null)
  const attempt = useRetry(loaded?.userId === userId && loaded.failed)
  useEffect(() => {
    let active = true
    getAccess().then(
      (access) => active && setLoaded({ userId, access, failed: false }),
      (error: unknown) => {
        console.error(error)
        if (active) setLoaded({ userId, access: null, failed: true })
      },
    )
    return () => {
      active = false
    }
  }, [userId, attempt])
  return loaded?.userId === userId ? loaded.access : undefined
}

/** The access ProtectedLayout loaded, for the "Pendências" item. */
export const AccessContext = createContext<HouseholdAccess | null>(null)

export function useAccess(): HouseholdAccess | null {
  return useContext(AccessContext)
}

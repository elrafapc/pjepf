import { useEffect, useState } from 'react'
import { isAdmin } from '../data/admin.ts'

/**
 * Whether the signed-in user is an admin (ADR-049): undefined while asking, false on any failure,
 * so a broken check hides the admin screen instead of showing it.
 */
export function useIsAdmin(enabled = true): boolean | undefined {
  const [admin, setAdmin] = useState<boolean | undefined>(undefined)
  useEffect(() => {
    if (!enabled) return
    let active = true
    isAdmin().then(
      (value) => active && setAdmin(value),
      () => active && setAdmin(false),
    )
    return () => {
      active = false
    }
  }, [enabled])
  return enabled ? admin : false
}

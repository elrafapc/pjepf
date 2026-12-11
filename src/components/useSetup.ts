import { useEffect, useState } from 'react'
import { getSetupFacts } from '../data/setup.ts'
import type { SetupFacts } from '../domain/setup.ts'
import { useDismissals } from './dismissals.ts'

/**
 * What the household already has, read again whenever `refreshKey` changes (the screen's own data
 * reloaded). Null while unknown, on failure, and where no hint can show anyway.
 */
export function useSetup(refreshKey: unknown): SetupFacts | null {
  const wanted = useDismissals() !== null
  const [facts, setFacts] = useState<SetupFacts | null>(null)
  useEffect(() => {
    if (!wanted) return
    let active = true
    getSetupFacts().then(
      (value) => active && setFacts(value),
      () => active && setFacts(null),
    )
    return () => {
      active = false
    }
  }, [wanted, refreshKey])
  return wanted ? facts : null
}

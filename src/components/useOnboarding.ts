import { createContext, useContext, useEffect, useState } from 'react'
import { getOnboardingStatus } from '../data/onboarding.ts'
import type { OnboardingStatus } from '../domain/onboarding.ts'
import { useRetry } from './useRetry.ts'

/**
 * The signed-in user's onboarding status (ADR-050): undefined while asking; null without a
 * household or on any failure, so a broken check never locks anyone out of the app. A failed check
 * is logged and asked again (useRetry), so it never silently skips the onboarding for the rest of
 * the session.
 */
export function useOnboardingStatus(userId: string): OnboardingStatus | null | undefined {
  const [loaded, setLoaded] = useState<{ userId: string; status: OnboardingStatus | null; failed: boolean } | null>(
    null,
  )
  const attempt = useRetry(loaded?.userId === userId && loaded.failed)
  useEffect(() => {
    let active = true
    getOnboardingStatus(userId).then(
      (status) => active && setLoaded({ userId, status, failed: false }),
      (error: unknown) => {
        console.error(error)
        if (active) setLoaded({ userId, status: null, failed: true })
      },
    )
    return () => {
      active = false
    }
  }, [userId, attempt])
  return loaded?.userId === userId ? loaded.status : undefined
}

/** The status ProtectedLayout loaded, for "Montar meu plano" in "Pendências". */
export const OnboardingContext = createContext<OnboardingStatus | null>(null)

export function useOnboarding(): OnboardingStatus | null {
  return useContext(OnboardingContext)
}

import { createContext, useContext, useEffect, useState } from 'react'
import { getOnboardingStatus } from '../data/onboarding.ts'
import type { OnboardingStatus } from '../domain/onboarding.ts'

/**
 * The signed-in user's onboarding status (ADR-050): undefined while asking; null without a
 * household or on any failure, so a broken check never locks anyone out of the app.
 */
export function useOnboardingStatus(userId: string): OnboardingStatus | null | undefined {
  const [loaded, setLoaded] = useState<{ userId: string; status: OnboardingStatus | null } | null>(null)
  useEffect(() => {
    let active = true
    getOnboardingStatus(userId).then(
      (status) => active && setLoaded({ userId, status }),
      () => active && setLoaded({ userId, status: null }),
    )
    return () => {
      active = false
    }
  }, [userId])
  return loaded?.userId === userId ? loaded.status : undefined
}

/** The status ProtectedLayout loaded, for Início's "Montar meu plano". */
export const OnboardingContext = createContext<OnboardingStatus | null>(null)

export function useOnboarding(): OnboardingStatus | null {
  return useContext(OnboardingContext)
}

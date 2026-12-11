import { useEffect, useState } from 'react'

/** Delays between automatic retries after a failed load; then only focus or a visible tab retries. */
export const RETRY_DELAYS_MS = [2_000, 10_000, 30_000]

/**
 * A counter to put in a loading effect's dependencies. While `failed`, it goes up after each delay
 * in RETRY_DELAYS_MS and whenever the window regains focus or the tab becomes visible, so a check
 * that failed once (offline, a deploy racing a migration) is asked again instead of staying wrong
 * until the page is reloaded.
 */
export function useRetry(failed: boolean): number {
  const [attempt, setAttempt] = useState(0)
  const [timed, setTimed] = useState(0)

  useEffect(() => {
    if (!failed) return
    const retry = () => setAttempt((value) => value + 1)
    const onVisible = () => document.visibilityState === 'visible' && retry()
    window.addEventListener('focus', retry)
    document.addEventListener('visibilitychange', onVisible)
    const delay = RETRY_DELAYS_MS[timed]
    const timer =
      delay === undefined
        ? undefined
        : window.setTimeout(() => {
            setTimed((value) => value + 1)
            retry()
          }, delay)
    return () => {
      window.removeEventListener('focus', retry)
      document.removeEventListener('visibilitychange', onVisible)
      window.clearTimeout(timer)
    }
  }, [failed, timed])

  return attempt
}

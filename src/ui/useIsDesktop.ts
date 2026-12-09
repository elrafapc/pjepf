import { useSyncExternalStore } from 'react'
import { DESKTOP_MIN_WIDTH } from '../domain/backupSchedule.ts'

const QUERY = `(min-width: ${DESKTOP_MIN_WIDTH}px)`

function media(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null
}

function subscribe(onChange: () => void): () => void {
  const list = media()
  list?.addEventListener?.('change', onChange)
  return () => list?.removeEventListener?.('change', onChange)
}

/** True from 1024px wide: top bar instead of bottom nav (ADR-038). Decided in JS so tests can check it. */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, () => media()?.matches ?? false)
}

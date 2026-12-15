import { useSyncExternalStore } from 'react'

const QUERY = '(max-width: 599px)'

function media(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null
}

function subscribe(onChange: () => void): () => void {
  const list = media()
  list?.addEventListener?.('change', onChange)
  return () => list?.removeEventListener?.('change', onChange)
}

/** True below 600px wide (the same breakpoint where BottomSheet becomes a dialog). Decided in JS so tests can check it. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => media()?.matches ?? false)
}

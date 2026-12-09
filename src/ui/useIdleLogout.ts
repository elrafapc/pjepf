import { useEffect, useRef } from 'react'

export const IDLE_MS = 15 * 60 * 1000

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel', 'scroll'] as const

/**
 * Calls `onIdle` after 15 minutes without activity, or when the tab becomes visible again after
 * 15+ minutes hidden (ADR-028). There is no way to turn it off.
 */
export function useIdleLogout(onIdle: () => void, active: boolean): void {
  const callback = useRef(onIdle)
  useEffect(() => {
    callback.current = onIdle
  })

  useEffect(() => {
    if (!active) return
    let timer: ReturnType<typeof setTimeout>
    let hiddenAt: number | null = null

    const arm = () => {
      clearTimeout(timer)
      timer = setTimeout(() => callback.current(), IDLE_MS)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      const away = hiddenAt === null ? 0 : Date.now() - hiddenAt
      hiddenAt = null
      if (away >= IDLE_MS) callback.current()
      else arm()
    }

    arm()
    // Capture so scrolling inside any container counts (scroll does not bubble).
    for (const name of ACTIVITY_EVENTS) document.addEventListener(name, arm, { capture: true, passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(timer)
      for (const name of ACTIVITY_EVENTS) document.removeEventListener(name, arm, { capture: true })
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [active])
}

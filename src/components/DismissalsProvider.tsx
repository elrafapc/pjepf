import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getDismissed, saveDismissed } from '../data/preferences.ts'
import { DismissalsContext } from './dismissals.ts'
import { useRetry } from './useRetry.ts'

export function DismissalsProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [loaded, setLoaded] = useState<{ userId: string; ids: string[] } | null>(null)
  const [failed, setFailed] = useState(false)
  // Unknown = show nothing, rather than bring back what was dismissed; but ask again, or the hints
  // and "Primeiros passos" would stay hidden for the whole session after one failed read.
  const attempt = useRetry(failed)

  useEffect(() => {
    let active = true
    getDismissed().then(
      (ids) => {
        if (!active) return
        setFailed(false)
        setLoaded({ userId, ids })
      },
      (error: unknown) => {
        console.error(error)
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [userId, attempt])

  const ids = loaded?.userId === userId ? loaded.ids : null

  const add = useCallback(
    (id: string) => {
      if (!ids || ids.includes(id)) return
      const next = [...ids, id]
      setLoaded({ userId, ids: next })
      // Offline: it stays hidden until the app is opened again.
      saveDismissed(next).catch(() => undefined)
    },
    [ids, userId],
  )

  const value = useMemo(() => (ids ? { has: (id: string) => ids.includes(id), add } : null), [ids, add])
  return <DismissalsContext.Provider value={value}>{children}</DismissalsContext.Provider>
}

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { listMembers } from '../data/members.ts'
import type { Member } from '../domain/members.ts'
import { AuthorsContext } from './authors.ts'
import { useRetry } from './useRetry.ts'

/** Loads the members once for every screen. While unknown or failed, no row names its author. */
export function AuthorsProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [loaded, setLoaded] = useState<{ userId: string; members: Member[] } | null>(null)
  const [failed, setFailed] = useState(false)
  const [version, setVersion] = useState(0)
  const attempt = useRetry(failed)

  useEffect(() => {
    let active = true
    listMembers().then(
      (members) => {
        if (!active) return
        setFailed(false)
        setLoaded({ userId, members })
      },
      (error: unknown) => {
        console.error(error)
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [userId, attempt, version])

  const reload = useCallback(() => setVersion((value) => value + 1), [])
  const members = loaded?.userId === userId ? loaded.members : null
  const value = useMemo(() => (members ? { members, reload } : null), [members, reload])
  return <AuthorsContext.Provider value={value}>{children}</AuthorsContext.Provider>
}

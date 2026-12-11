import { useEffect, useState } from 'react'
import { fetchDeployedVersion, runningVersion } from '../data/appVersion.ts'

export const VERSION_POLL_MS = 5 * 60 * 1000

/** True once a deploy other than the running one is found. Checks every 5 minutes and on focus. */
export function useNewVersion(): boolean {
  const [available, setAvailable] = useState(false)

  useEffect(() => {
    const running = runningVersion()
    if (!running || available) return
    let active = true
    async function check() {
      const deployed = await fetchDeployedVersion()
      if (active && deployed !== null && deployed !== running) setAvailable(true)
    }
    const onFocus = () => void check()
    const timer = setInterval(onFocus, VERSION_POLL_MS)
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [available])

  return available
}

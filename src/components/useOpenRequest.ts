import { useLocation, useSearchParams } from 'react-router-dom'

/**
 * "?abrir=<sheet>": hints and "Pendências" link straight to a sheet. The screen shows it while the
 * parameter is there and calls `done` when the sheet closes.
 */
export function useOpenRequest(): { request: string | null; done: () => void } {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const request = params.get('abrir')
  function done() {
    if (request === null) return
    const next = new URLSearchParams(params)
    next.delete('abrir')
    setParams(next, { replace: true, state })
  }
  return { request, done }
}

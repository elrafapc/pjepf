import { useEffect } from 'react'

/** How long a toast stays on screen. */
export const TOAST_MS = 4000

type ToastProps = {
  /** Null = nothing shown. A new message restarts the timer. */
  message: string | null
  onDone: () => void
}

/** A short confirmation ("Lançado: Mercado R$ 45,90"), announced politely, gone after a few seconds. */
export function Toast({ message, onDone }: ToastProps) {
  useEffect(() => {
    if (message === null) return
    const timer = setTimeout(onDone, TOAST_MS)
    return () => clearTimeout(timer)
  }, [message, onDone])

  return (
    <p role="status" className={message ? 'toast' : 'toast toast--empty'}>
      {message ? `✓ ${message}` : ''}
    </p>
  )
}

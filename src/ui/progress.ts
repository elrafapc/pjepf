export type ProgressTone = 'ok' | 'warn' | 'over'

/** pine up to 80%, brass above 80%, clay above 100% (DESIGN.md). */
export function progressTone(ratio: number): ProgressTone {
  if (ratio > 1) return 'over'
  if (ratio > 0.8) return 'warn'
  return 'ok'
}

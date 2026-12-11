// Which build is running and which one is deployed (ADR-052).

/** undefined in dev and tests, where there is no build to compare. */
export function runningVersion(): string | undefined {
  return import.meta.env.VITE_APP_VERSION
}

/** The version of the deploy being served now; null when it can't be told (offline, bad answer). */
export async function fetchDeployedVersion(): Promise<string | null> {
  try {
    const response = await fetch('/version.json', { cache: 'no-store' })
    if (!response.ok) return null
    const body: unknown = await response.json()
    const version = (body as { version?: unknown } | null)?.version
    return typeof version === 'string' && version !== '' ? version : null
  } catch {
    return null
  }
}

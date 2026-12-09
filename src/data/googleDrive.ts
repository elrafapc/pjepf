// Google Drive access for the in-app backup (T24a follow-up). Google Identity Services token
// client, scope drive.file only (files this app creates). The access token lives in this module's
// memory: never in the database, localStorage or sessionStorage.

const GIS_URL = 'https://accounts.google.com/gsi/client'
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const FOLDER_NAME = 'PJ&PF – Backups'
const TOKEN_MARGIN_MS = 60_000

export type BackupErrorCode = 'not_configured' | 'popup_blocked' | 'consent_denied' | 'network' | 'drive' | 'timeout'

export class BackupError extends Error {
  readonly code: BackupErrorCode
  constructor(code: BackupErrorCode, message?: string) {
    super(message ?? code)
    this.code = code
  }
}

type TokenResponse = { access_token?: string; expires_in?: number | string; error?: string }
type TokenError = { type?: string }
type TokenClient = { requestAccessToken: (overrides?: { prompt?: string }) => void }
type GoogleGlobal = {
  accounts: {
    oauth2: {
      initTokenClient: (config: {
        client_id: string
        scope: string
        callback: (response: TokenResponse) => void
        error_callback: (error: TokenError) => void
      }) => TokenClient
      revoke: (token: string, done?: () => void) => void
    }
  }
}

declare global {
  interface Window {
    google?: GoogleGlobal
  }
}

let cached: { token: string; expiresAt: number } | null = null
let scriptPromise: Promise<void> | null = null

export function isDriveConfigured(): boolean {
  return Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID)
}

/** True while an unexpired access token is held in memory. */
export function hasAccessToken(now = Date.now()): boolean {
  return cached !== null && cached.expiresAt > now
}

/** Loads Google's script once. Safe to call early (on screen mount) so the click needs no download. */
export function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = GIS_URL
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      scriptPromise = null
      script.remove()
      reject(new BackupError('network', 'Could not load the Google script'))
    }
    document.head.appendChild(script)
  })
  return scriptPromise
}

/**
 * Asks Google for a token. Call it straight from the click handler so the consent popup counts as a
 * user gesture. A token still valid in memory is reused without a popup.
 */
export async function requestAccessToken(): Promise<string> {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
  if (!clientId) throw new BackupError('not_configured')
  if (cached && cached.expiresAt > Date.now()) return cached.token
  await loadGoogleScript()
  const oauth2 = window.google?.accounts?.oauth2
  if (!oauth2) throw new BackupError('network', 'Google script not available')
  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new BackupError('consent_denied', response.error))
          return
        }
        const seconds = Number(response.expires_in ?? 3600)
        cached = { token: response.access_token, expiresAt: Date.now() + seconds * 1000 - TOKEN_MARGIN_MS }
        resolve(response.access_token)
      },
      error_callback: (error) => {
        reject(new BackupError(error.type === 'popup_failed_to_open' ? 'popup_blocked' : 'consent_denied', error.type))
      },
    })
    client.requestAccessToken()
  })
}

/** Drops the token from memory and asks Google to revoke it. */
export async function revokeAccess(): Promise<void> {
  const token = cached?.token
  cached = null
  if (!token) return
  const oauth2 = window.google?.accounts?.oauth2
  if (!oauth2) return
  await new Promise<void>((resolve) => oauth2.revoke(token, () => resolve()))
}

async function driveFetch(token: string, url: string, init: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } })
  } catch {
    throw new BackupError('network')
  }
  if (response.status === 401) cached = null
  return response
}

async function createFolder(token: string): Promise<string> {
  const response = await driveFetch(token, 'https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
  })
  if (!response.ok) throw new BackupError('drive', `Drive folder: ${response.status}`)
  const body = (await response.json()) as { id?: string }
  if (!body.id) throw new BackupError('drive', 'Drive folder: no id')
  return body.id
}

async function uploadFile(token: string, folderId: string, name: string, content: string): Promise<Response> {
  const boundary = `pjepf-${Math.random().toString(36).slice(2)}`
  const metadata = JSON.stringify({ name, parents: [folderId], mimeType: 'application/json' })
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${boundary}--`
  return driveFetch(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })
}

/**
 * Uploads the file into the backup folder. `folderId` is the remembered one; when it is missing or
 * Drive no longer has it (deleted by hand), the folder is created again. Returns the folder used.
 */
export async function uploadBackup(token: string, folderId: string | null, name: string, content: string): Promise<{ folderId: string }> {
  let folder = folderId ?? (await createFolder(token))
  let response = await uploadFile(token, folder, name, content)
  if (response.status === 404 && folderId) {
    folder = await createFolder(token)
    response = await uploadFile(token, folder, name, content)
  }
  if (!response.ok) throw new BackupError('drive', `Drive upload: ${response.status}`)
  return { folderId: folder }
}

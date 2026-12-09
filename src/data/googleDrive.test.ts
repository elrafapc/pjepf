// Google Identity Services and the Drive API are mocked; nothing here reaches Google.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Callbacks = { callback: (r: Record<string, unknown>) => void; error_callback: (e: { type?: string }) => void }
let outcome: (cb: Callbacks) => void = () => {}
const revoke = vi.fn((_token: string, done?: () => void) => done?.())

function installGoogle() {
  window.google = {
    accounts: {
      oauth2: {
        initTokenClient: (config: Callbacks & { client_id: string; scope: string }) => {
          expect(config.client_id).toBe('fake-client-id')
          expect(config.scope).toBe('https://www.googleapis.com/auth/drive.file')
          return { requestAccessToken: () => outcome(config) }
        },
        revoke,
      },
    },
  } as unknown as typeof window.google
}

async function load() {
  vi.resetModules()
  return import('./googleDrive.ts')
}

beforeEach(() => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'fake-client-id')
  installGoogle()
  outcome = (cb) => cb.callback({ access_token: 'tok-1', expires_in: 3600 })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  delete window.google
  localStorage.clear()
  sessionStorage.clear()
})

describe('requestAccessToken', () => {
  it('fails as not_configured without a client id', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '')
    const { requestAccessToken } = await load()
    await expect(requestAccessToken()).rejects.toMatchObject({ code: 'not_configured' })
  })

  it('keeps the token in memory only and reuses it without a second popup', async () => {
    const { requestAccessToken, hasAccessToken } = await load()
    expect(await requestAccessToken()).toBe('tok-1')
    expect(hasAccessToken()).toBe(true)
    expect(JSON.stringify({ ...localStorage })).not.toContain('tok-1')
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('tok-1')
    outcome = () => {
      throw new Error('asked again')
    }
    expect(await requestAccessToken()).toBe('tok-1')
  })

  it('asks again once the token expired', async () => {
    const { requestAccessToken, hasAccessToken } = await load()
    await requestAccessToken()
    expect(hasAccessToken(Date.now() + 3600 * 1000)).toBe(false)
  })

  it('maps a blocked popup', async () => {
    outcome = (cb) => cb.error_callback({ type: 'popup_failed_to_open' })
    const { requestAccessToken } = await load()
    await expect(requestAccessToken()).rejects.toMatchObject({ code: 'popup_blocked' })
  })

  it('maps a closed popup and a denied consent', async () => {
    const { requestAccessToken } = await load()
    outcome = (cb) => cb.error_callback({ type: 'popup_closed' })
    await expect(requestAccessToken()).rejects.toMatchObject({ code: 'consent_denied' })
    outcome = (cb) => cb.callback({ error: 'access_denied' })
    await expect(requestAccessToken()).rejects.toMatchObject({ code: 'consent_denied' })
  })

  it('revokes and forgets the token', async () => {
    const { requestAccessToken, revokeAccess, hasAccessToken } = await load()
    await requestAccessToken()
    await revokeAccess()
    expect(revoke).toHaveBeenCalledWith('tok-1', expect.any(Function))
    expect(hasAccessToken()).toBe(false)
  })
})

describe('uploadBackup', () => {
  const ok = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))

  it('creates the folder once, then uploads a multipart file into it', async () => {
    const fetchMock = vi.fn().mockImplementationOnce(() => ok({ id: 'folder-1' })).mockImplementationOnce(() => ok({ id: 'file-1' }))
    vi.stubGlobal('fetch', fetchMock)
    const { uploadBackup } = await load()
    const result = await uploadBackup('tok', null, 'backup-2026-12-09-1030.json', '{"a":1}')
    expect(result).toEqual({ folderId: 'folder-1' })
    const [folderUrl, folderInit] = fetchMock.mock.calls[0]!
    expect(folderUrl).toContain('/drive/v3/files')
    expect(JSON.parse(folderInit.body)).toMatchObject({ name: 'PJ&PF – Backups', mimeType: 'application/vnd.google-apps.folder' })
    expect(folderInit.headers.Authorization).toBe('Bearer tok')
    const [uploadUrl, uploadInit] = fetchMock.mock.calls[1]!
    expect(uploadUrl).toContain('uploadType=multipart')
    expect(uploadInit.headers['Content-Type']).toMatch(/^multipart\/related; boundary=/)
    expect(uploadInit.body).toContain('"parents":["folder-1"]')
    expect(uploadInit.body).toContain('"name":"backup-2026-12-09-1030.json"')
    expect(uploadInit.body).toContain('{"a":1}')
  })

  it('uploads straight into the remembered folder', async () => {
    const fetchMock = vi.fn().mockImplementation(() => ok({ id: 'file-1' }))
    vi.stubGlobal('fetch', fetchMock)
    const { uploadBackup } = await load()
    expect(await uploadBackup('tok', 'folder-0', 'b.json', '{}')).toEqual({ folderId: 'folder-0' })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('creates the folder again when the remembered one is gone', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => ok({ error: 'not found' }, 404))
      .mockImplementationOnce(() => ok({ id: 'folder-2' }))
      .mockImplementationOnce(() => ok({ id: 'file-1' }))
    vi.stubGlobal('fetch', fetchMock)
    const { uploadBackup } = await load()
    expect(await uploadBackup('tok', 'folder-0', 'b.json', '{}')).toEqual({ folderId: 'folder-2' })
  })

  it('maps a Drive error and a network failure', async () => {
    const { uploadBackup } = await load()
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => ok({}, 403)))
    await expect(uploadBackup('tok', 'f', 'b.json', '{}')).rejects.toMatchObject({ code: 'drive' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(uploadBackup('tok', 'f', 'b.json', '{}')).rejects.toMatchObject({ code: 'network' })
  })
})

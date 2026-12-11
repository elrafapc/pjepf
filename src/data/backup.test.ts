// In-app backup: the file, the Drive path with Google mocked, the 30 s timeout, download as a backup.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SCHEMA_VERSION, TABLE_NAMES, validateBackup, type Row } from '../domain/backup.ts'

const updates: Record<string, unknown>[] = []
const tables: Record<string, Row[]> = { households: [{ id: 'h1', name: 'Fake household' }], transactions: [{ id: 't1' }] }
let rpcResult: { data: unknown; error: { message: string } | null } = {
  data: [{ user_id: 'u1', email: 'a@example.com' }],
  error: null,
}

function from(table: string) {
  const builder = {
    select: () => builder,
    order: () => builder,
    range: () => builder,
    update: (values: Record<string, unknown>) => {
      updates.push({ table, ...values })
      return { eq: () => Promise.resolve({ error: null }) }
    },
    then: (resolve: (value: unknown) => void) => resolve({ data: tables[table] ?? [], error: null }),
  }
  return builder
}

vi.mock('./client.ts', () => ({ getClient: () => ({ from, rpc: () => Promise.resolve(rpcResult) }) }))

const drive = {
  requestAccessToken: vi.fn(),
  uploadBackup: vi.fn(),
  revokeAccess: vi.fn(),
  hasAccessToken: vi.fn(() => false),
  loadGoogleScript: vi.fn(),
  isDriveConfigured: vi.fn(() => true),
}
vi.mock('./googleDrive.ts', async () => {
  const actual = await vi.importActual<typeof import('./googleDrive.ts')>('./googleDrive.ts')
  return { ...actual, ...drive }
})

const { BackupError, backupToDrive, buildBackupFile, disconnectDrive, downloadBackup } = await import('./backup.ts')

const state = { householdId: 'h1', householdCreatedAt: '2026-01-01T00:00:00Z', lastBackupAt: null, driveFolderId: null, driveConnected: false }

beforeEach(() => {
  updates.length = 0
  rpcResult = { data: [{ user_id: 'u1', email: 'a@example.com' }], error: null }
  drive.requestAccessToken.mockResolvedValue('token')
  drive.uploadBackup.mockResolvedValue({ folderId: 'folder-1' })
  drive.revokeAccess.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('buildBackupFile', () => {
  it('has every table, the member emails and the schema version, and passes the restore validation', async () => {
    const file = await buildBackupFile('h1', new Date('2026-12-09T10:30:00Z'))
    expect(Object.keys(file.tables).sort()).toEqual([...TABLE_NAMES].sort())
    expect(file.counts.transactions).toBe(1)
    expect(file.users).toEqual([{ id: 'u1', email: 'a@example.com' }])
    expect(file.schemaVersion).toBe(SCHEMA_VERSION)
    expect(validateBackup(file, SCHEMA_VERSION)).toEqual([])
  })

  it('fails when the member emails cannot be read', async () => {
    rpcResult = { data: null, error: { message: 'denied' } }
    await expect(buildBackupFile('h1')).rejects.toThrow('denied')
  })
})

describe('backupToDrive', () => {
  it('uploads backup-YYYY-MM-DD-HHmm.json, then remembers the folder and the date', async () => {
    const result = await backupToDrive(state)
    expect(result.fileName).toMatch(/^backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/)
    const [token, folderId, name, content] = drive.uploadBackup.mock.calls[0]!
    expect(token).toBe('token')
    expect(folderId).toBeNull()
    expect(name).toBe(result.fileName)
    expect(JSON.parse(content as string).counts.transactions).toBe(1)
    expect(updates).toEqual([{ table: 'households', last_backup_at: result.at.toISOString(), drive_folder_id: 'folder-1' }])
  })

  it('reuses the remembered folder', async () => {
    await backupToDrive({ ...state, driveFolderId: 'folder-0' })
    expect(drive.uploadBackup.mock.calls[0]![1]).toBe('folder-0')
  })

  it('asks Google for the token before reading any data (inside the click)', async () => {
    const order: string[] = []
    drive.requestAccessToken.mockImplementation(() => {
      order.push('token')
      return Promise.resolve('token')
    })
    drive.uploadBackup.mockImplementation(() => {
      order.push('upload')
      return Promise.resolve({ folderId: 'f' })
    })
    await backupToDrive(state)
    expect(order).toEqual(['token', 'upload'])
  })

  it.each(['popup_blocked', 'consent_denied', 'network', 'drive'] as const)('passes a %s error through and saves nothing', async (code) => {
    drive.requestAccessToken.mockRejectedValue(new BackupError(code))
    await expect(backupToDrive(state)).rejects.toMatchObject({ code })
    expect(updates).toEqual([])
  })

  it('gives up with a timeout after 30 seconds instead of staying on the loader', async () => {
    vi.useFakeTimers()
    drive.requestAccessToken.mockReturnValue(new Promise(() => {}))
    const outcome = backupToDrive(state).catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(29_999)
    let settled = false
    void outcome.then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await outcome).toMatchObject({ code: 'timeout' })
    expect(updates).toEqual([])
  })

  it('does not record a backup that finished after the timeout', async () => {
    vi.useFakeTimers()
    let release: (value: { folderId: string }) => void = () => {}
    drive.uploadBackup.mockReturnValue(new Promise((resolve) => (release = resolve)))
    const outcome = backupToDrive(state).catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await outcome).toMatchObject({ code: 'timeout' })
    release({ folderId: 'late' })
    await vi.advanceTimersByTimeAsync(0)
    expect(updates).toEqual([])
  })
})

describe('downloadBackup', () => {
  it('saves a file on the device and counts as the backup', async () => {
    const createObjectURL = vi.fn(() => 'blob:fake')
    const revokeObjectURL = vi.fn()
    Object.assign(URL, { createObjectURL, revokeObjectURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const result = await downloadBackup(state)
    expect(click).toHaveBeenCalledOnce()
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(updates).toEqual([{ table: 'households', last_backup_at: result.at.toISOString() }])
    expect(drive.requestAccessToken).not.toHaveBeenCalled()
    click.mockRestore()
  })
})

describe('disconnectDrive', () => {
  it('revokes the token and forgets the folder', async () => {
    await disconnectDrive('h1')
    expect(drive.revokeAccess).toHaveBeenCalledOnce()
    expect(updates).toEqual([{ table: 'households', drive_folder_id: null }])
  })
})

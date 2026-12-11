// In-app backup (T24a follow-up, ADR-034): the same JSON as `npm run backup`, built in the browser
// with the signed-in user's session (RLS limits it to the household; there is no secret key here),
// then saved to Google Drive or downloaded. Both count as "the week's backup".
import { assembleBackup, backupFileName, SCHEMA_VERSION, type BackupFile } from '../domain/backup.ts'
import { readTables } from './backupExport.ts'
import { getClient } from './client.ts'
import { BackupError, hasAccessToken, requestAccessToken, revokeAccess, uploadBackup } from './googleDrive.ts'

export { BackupError, isDriveConfigured, loadGoogleScript, type BackupErrorCode } from './googleDrive.ts'

export const BACKUP_TIMEOUT_MS = 30_000

export type BackupState = {
  householdId: string
  householdCreatedAt: string
  lastBackupAt: string | null
  driveFolderId: string | null
  /** A Google token is held in memory right now. */
  driveConnected: boolean
}

export type BackupResult = { fileName: string; at: Date }

type StateRow = { id: string; created_at: string; last_backup_at: string | null; drive_folder_id: string | null }

export async function getBackupState(): Promise<BackupState | null> {
  const { data, error } = await getClient()
    .from('households')
    .select('id, created_at, last_backup_at, drive_folder_id')
    .order('created_at')
    .limit(1)
    .maybeSingle<StateRow>()
  if (error) throw new Error(`Failed to load backup state: ${error.message}`)
  if (!data) return null
  return {
    householdId: data.id,
    householdCreatedAt: data.created_at,
    lastBackupAt: data.last_backup_at,
    driveFolderId: data.drive_folder_id,
    driveConnected: hasAccessToken(),
  }
}

async function updateHousehold(householdId: string, values: Record<string, string | null>): Promise<void> {
  const { error } = await getClient().from('households').update(values).eq('id', householdId)
  if (error) throw new Error(`Failed to save backup state: ${error.message}`)
}

/** The same file as `npm run backup`: every table, the member emails (restore remaps users by them). */
export async function buildBackupFile(householdId: string, now = new Date()): Promise<BackupFile> {
  const client = getClient()
  const tables = await readTables(client)
  const { data, error } = await client.rpc('backup_member_emails', { target_household_id: householdId })
  if (error) throw new Error(`Could not read member emails: ${error.message}`)
  const users = ((data ?? []) as { user_id: string; email: string }[]).map((row) => ({ id: row.user_id, email: row.email }))
  return assembleBackup(tables, users, SCHEMA_VERSION, now)
}

/** Fails with `timeout` when the work takes longer than the limit; `isCancelled` lets the work stop writing after that. */
async function withTimeout<T>(work: (isCancelled: () => boolean) => Promise<T>, ms: number): Promise<T> {
  let cancelled = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      cancelled = true
      reject(new BackupError('timeout'))
    }, ms)
  })
  try {
    return await Promise.race([work(() => cancelled), timeout])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Builds the backup and uploads it to the "PJ&PF – Backups" folder of the user's Google Drive.
 * Start it from the click handler: the first thing it does is open Google's consent popup.
 */
export function backupToDrive(state: BackupState, timeoutMs = BACKUP_TIMEOUT_MS): Promise<BackupResult> {
  return withTimeout(async (isCancelled) => {
    const token = await requestAccessToken()
    const now = new Date()
    const file = await buildBackupFile(state.householdId, now)
    const fileName = backupFileName(now)
    const { folderId } = await uploadBackup(token, state.driveFolderId, fileName, JSON.stringify(file, null, 2))
    if (isCancelled()) throw new BackupError('timeout')
    await updateHousehold(state.householdId, { last_backup_at: now.toISOString(), drive_folder_id: folderId })
    return { fileName, at: now }
  }, timeoutMs)
}

function saveToDevice(name: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** Builds the backup and saves it as a file on the device. Counts as the week's backup. */
export function downloadBackup(state: BackupState, timeoutMs = BACKUP_TIMEOUT_MS): Promise<BackupResult> {
  return withTimeout(async (isCancelled) => {
    const now = new Date()
    const file = await buildBackupFile(state.householdId, now)
    if (isCancelled()) throw new BackupError('timeout')
    const fileName = backupFileName(now)
    saveToDevice(fileName, JSON.stringify(file, null, 2))
    await updateHousehold(state.householdId, { last_backup_at: now.toISOString() })
    return { fileName, at: now }
  }, timeoutMs)
}

/** Revokes the Google token held in memory and forgets the remembered folder. */
export async function disconnectDrive(householdId: string): Promise<void> {
  await revokeAccess()
  await updateHousehold(householdId, { drive_folder_id: null })
}

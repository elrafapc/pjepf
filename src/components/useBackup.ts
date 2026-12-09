import { useCallback, useEffect, useState } from 'react'
import {
  BackupError,
  backupToDrive,
  disconnectDrive,
  downloadBackup,
  getBackupState,
  isDriveConfigured,
  loadGoogleScript,
  type BackupResult,
  type BackupState,
} from '../data/backup.ts'

const text = {
  notConfigured: 'O Google Drive não está configurado neste app. Baixe o backup no aparelho.',
  popupBlocked: 'O navegador bloqueou a janela do Google. Libere pop-ups para este site ou baixe o backup no aparelho.',
  consentDenied: 'A permissão do Google Drive não foi concedida. Você pode tentar de novo ou baixar o backup no aparelho.',
  network: 'Sem conexão com o Google. Confira a internet ou baixe o backup no aparelho.',
  drive: 'O Google Drive não aceitou o envio. Baixe o backup no aparelho.',
  timeout: 'O backup demorou mais de 30 segundos e foi cancelado. Tente de novo ou baixe no aparelho.',
  other: 'Não foi possível fazer o backup. Tente de novo ou baixe no aparelho.',
  disconnectFailed: 'Não foi possível desconectar o Google Drive.',
}

export function backupErrorMessage(error: unknown): string {
  if (!(error instanceof BackupError)) return text.other
  switch (error.code) {
    case 'not_configured':
      return text.notConfigured
    case 'popup_blocked':
      return text.popupBlocked
    case 'consent_denied':
      return text.consentDenied
    case 'network':
      return text.network
    case 'drive':
      return text.drive
    case 'timeout':
      return text.timeout
  }
}

export function formatBackupDate(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export type BackupPhase =
  | { kind: 'idle' }
  | { kind: 'working'; via: 'drive' | 'download' }
  | { kind: 'done'; via: 'drive' | 'download'; result: BackupResult }
  | { kind: 'error'; message: string }

/** Tells every mounted useBackup that a backup was just saved (Mais and the weekly prompt share state this way). */
const BACKUP_EVENT = 'pjepf:backup-saved'

/**
 * State and actions of the backup: load the household's backup info once, run a Drive backup or a
 * download, report progress. `enabled = false` skips the load (e.g. the weekly prompt on a phone).
 */
export function useBackup(enabled = true) {
  const [state, setState] = useState<BackupState | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [phase, setPhase] = useState<BackupPhase>({ kind: 'idle' })

  useEffect(() => {
    if (!enabled) return
    let active = true
    getBackupState()
      .then((next) => {
        if (active) setState(next)
      })
      .catch(() => {
        // No state: no prompt. Mais shows the buttons disabled.
      })
      .finally(() => {
        if (active) setLoaded(true)
      })
    if (isDriveConfigured()) loadGoogleScript().catch(() => {})
    return () => {
      active = false
    }
  }, [enabled])

  useEffect(() => {
    const onSaved = (event: Event) => {
      const at = (event as CustomEvent<string>).detail
      setState((current) => (current ? { ...current, lastBackupAt: at } : current))
    }
    window.addEventListener(BACKUP_EVENT, onSaved)
    return () => window.removeEventListener(BACKUP_EVENT, onSaved)
  }, [])

  const finish = useCallback((via: 'drive' | 'download', result: BackupResult) => {
    setPhase({ kind: 'done', via, result })
    window.dispatchEvent(new CustomEvent(BACKUP_EVENT, { detail: result.at.toISOString() }))
  }, [])

  /** Call straight from the click: the consent popup must open inside the user gesture. */
  const runDrive = useCallback(() => {
    if (!state) return
    setPhase({ kind: 'working', via: 'drive' })
    backupToDrive(state)
      .then((result) => {
        setState((current) => (current ? { ...current, driveConnected: true } : current))
        finish('drive', result)
      })
      .catch((error: unknown) => setPhase({ kind: 'error', message: backupErrorMessage(error) }))
  }, [state, finish])

  const runDownload = useCallback(() => {
    if (!state) return
    setPhase({ kind: 'working', via: 'download' })
    downloadBackup(state)
      .then((result) => finish('download', result))
      .catch((error: unknown) => setPhase({ kind: 'error', message: backupErrorMessage(error) }))
  }, [state, finish])

  const disconnect = useCallback(() => {
    if (!state) return
    disconnectDrive(state.householdId)
      .then(() => setState((current) => (current ? { ...current, driveFolderId: null, driveConnected: false } : current)))
      .catch(() => setPhase({ kind: 'error', message: text.disconnectFailed }))
  }, [state])

  const reset = useCallback(() => setPhase({ kind: 'idle' }), [])

  return { state, loaded, phase, runDrive, runDownload, disconnect, reset }
}

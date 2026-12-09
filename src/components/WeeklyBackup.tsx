import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { promptState } from '../domain/backupSchedule.ts'
import { Button } from '../ui/Button.tsx'
import { formatBackupDate, useBackup } from './useBackup.ts'
import { WeeklyBackupContext } from './useWeeklyBackup.ts'

const DISMISSED_KEY = 'pjepf.weeklyBackupDismissed'

const text = {
  title: 'Backup semanal',
  body: 'Salve uma cópia dos seus dados no Google Drive. Leva poucos segundos.',
  drive: 'Fazer backup no Google Drive',
  download: 'Baixar no aparelho',
  later: 'Agora não',
  working: 'Realizando backup de dados…',
  saved: (when: string) => `Backup salvo ✓ ${when}`,
  continue: 'Continuar',
  close: 'Fechar',
}

function useViewportWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth)
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return width
}

function readDismissed(): boolean {
  try {
    return sessionStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * The weekly backup prompt: on the first open of an ISO week with no backup, and only on viewports
 * of 1024px or more, a full-screen "Backup semanal". "Agora não" hides it for this session and
 * leaves a banner on Início. Below 1024px nothing is shown and nothing is fetched.
 */
export function WeeklyBackupProvider({ children, now = () => new Date() }: { children: ReactNode; now?: () => Date }) {
  const width = useViewportWidth()
  const desktop = width >= 1024
  const { state, phase, runDrive, runDownload, reset } = useBackup(desktop)
  const [dismissed, setDismissed] = useState(readDismissed)

  const { showPrompt, showBanner } = state
    ? promptState({ width, lastBackupAt: state.lastBackupAt, now: now(), dismissed })
    : { showPrompt: false, showBanner: false }

  const dismiss = useCallback(() => {
    try {
      sessionStorage.setItem(DISMISSED_KEY, '1')
    } catch {
      // Private mode: the dismissal then lasts until the next render only.
    }
    setDismissed(true)
    reset()
  }, [reset])

  const openPrompt = useCallback(() => {
    try {
      sessionStorage.removeItem(DISMISSED_KEY)
    } catch {
      // Nothing stored to remove.
    }
    setDismissed(false)
  }, [])

  const value = useMemo(() => ({ bannerVisible: showBanner && desktop, openPrompt }), [showBanner, desktop, openPrompt])
  // The overlay stays while a backup is running, finished or failed, even after the week counts as done.
  const overlay = desktop && (showPrompt || phase.kind !== 'idle')

  return (
    <WeeklyBackupContext.Provider value={value}>
      {children}
      {overlay && (
        <div className="backup-overlay" role="dialog" aria-modal="true" aria-labelledby="backup-overlay-title">
          <div className="backup-overlay__body">
            {phase.kind === 'working' ? (
              <>
                <span className="backup-spinner" aria-hidden="true" />
                <p role="status" className="t-title">
                  {text.working}
                </p>
              </>
            ) : phase.kind === 'done' ? (
              <>
                <h1 id="backup-overlay-title" className="t-title">
                  {text.saved(formatBackupDate(phase.result.at.toISOString()))}
                </h1>
                <Button onClick={reset} autoFocus>
                  {text.continue}
                </Button>
              </>
            ) : (
              <>
                <h1 id="backup-overlay-title" className="t-title">
                  {text.title}
                </h1>
                {phase.kind === 'error' ? (
                  <p role="alert" className="t-body tone-alert">
                    ▲ {phase.message}
                  </p>
                ) : (
                  <p className="t-body">{text.body}</p>
                )}
                <div className="backup-overlay__actions">
                  {phase.kind === 'error' ? (
                    <>
                      <Button block onClick={runDownload} autoFocus>
                        {text.download}
                      </Button>
                      <Button block variant="ghost" onClick={dismiss}>
                        {text.close}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button block onClick={runDrive} autoFocus>
                        {text.drive}
                      </Button>
                      <Button block variant="secondary" onClick={runDownload}>
                        {text.download}
                      </Button>
                      <Button block variant="ghost" onClick={dismiss}>
                        {text.later}
                      </Button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </WeeklyBackupContext.Provider>
  )
}

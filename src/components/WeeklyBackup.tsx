import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { backupReminderDue, isDesktopWidth } from '../domain/backupSchedule.ts'
import { Button } from '../ui/Button.tsx'
import { formatBackupDate, useBackup } from './useBackup.ts'
import { WeeklyBackupContext } from './useWeeklyBackup.ts'

const text = {
  title: 'Backup semanal',
  body: 'Salve uma cópia dos seus dados no Google Drive. Leva poucos segundos.',
  drive: 'Fazer backup no Google Drive',
  download: 'Baixar no aparelho',
  cancel: 'Cancelar',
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

/**
 * The weekly backup (ADR-034, ADR-053): says whether the reminder is due and holds the full-screen
 * "Backup semanal", which opens only when asked for from "Pendências". Desktop only: below 1024px
 * nothing is shown and nothing is fetched.
 */
export function WeeklyBackupProvider({ children, now = () => new Date() }: { children: ReactNode; now?: () => Date }) {
  const width = useViewportWidth()
  const desktop = isDesktopWidth(width)
  const { state, phase, runDrive, runDownload, reset } = useBackup(desktop)
  const [open, setOpen] = useState(false)

  const due = state
    ? backupReminderDue({
        width,
        householdCreatedAt: state.householdCreatedAt,
        lastBackupAt: state.lastBackupAt,
        now: now(),
      })
    : false

  const openPrompt = useCallback(() => setOpen(true), [])
  const close = useCallback(() => {
    setOpen(false)
    reset()
  }, [reset])

  const value = useMemo(() => ({ due, openPrompt }), [due, openPrompt])
  // A backup that is running, finished or failed keeps the overlay until the user closes it.
  const overlay = desktop && (open || phase.kind !== 'idle')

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
                <Button onClick={close} autoFocus>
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
                      <Button block variant="ghost" onClick={close}>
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
                      <Button block variant="ghost" onClick={close}>
                        {text.cancel}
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

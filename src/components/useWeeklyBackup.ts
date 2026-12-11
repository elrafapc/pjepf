import { createContext, useContext } from 'react'

export type WeeklyBackupValue = {
  /** The week's backup is missing and the reminder applies (desktop, household a week old). */
  due: boolean
  /** Opens the full-screen "Backup semanal". */
  openPrompt: () => void
}

export const WeeklyBackupContext = createContext<WeeklyBackupValue>({ due: false, openPrompt: () => {} })

/** The "Pendências" panel reads its backup reminder from here. */
export function useWeeklyBackup(): WeeklyBackupValue {
  return useContext(WeeklyBackupContext)
}

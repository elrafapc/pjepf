import { createContext, useContext } from 'react'

export type WeeklyBackupValue = { bannerVisible: boolean; openPrompt: () => void }

export const WeeklyBackupContext = createContext<WeeklyBackupValue>({ bannerVisible: false, openPrompt: () => {} })

/** Início uses this for the "Backup da semana pendente" banner (desktop only, after "Agora não"). */
export function useWeeklyBackup(): WeeklyBackupValue {
  return useContext(WeeklyBackupContext)
}

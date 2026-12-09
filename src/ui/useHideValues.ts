import { createContext, useContext } from 'react'

export type HideValuesState = { hidden: boolean; toggle: () => void }

export const HideValuesContext = createContext<HideValuesState>({ hidden: false, toggle: () => {} })

export function useHideValues(): HideValuesState {
  return useContext(HideValuesContext)
}

import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { HideValuesContext, useHideValues } from './useHideValues.ts'
import { EyeIcon, EyeOffIcon } from './icons.tsx'

const STORAGE_KEY = 'financas:hide-values'

const text = {
  hide: 'Ocultar valores',
  show: 'Mostrar valores',
}

function readSaved(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function save(hidden: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, hidden ? '1' : '0')
  } catch {
    // Storage blocked (private mode): the choice only lasts for this session.
  }
}

/** Whether amounts are masked, saved per device (ADR-028). Outside a provider values stay visible. */
export function HideValuesProvider({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState(readSaved)
  const toggle = useCallback(() => {
    setHidden((current) => {
      save(!current)
      return !current
    })
  }, [])
  const value = useMemo(() => ({ hidden, toggle }), [hidden, toggle])
  return <HideValuesContext.Provider value={value}>{children}</HideValuesContext.Provider>
}

/** Eye icon button for the AppShell header. */
export function HideValuesToggle() {
  const { hidden, toggle } = useHideValues()
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={hidden ? text.show : text.hide}
      aria-pressed={hidden}
      onClick={toggle}
    >
      {hidden ? <EyeOffIcon /> : <EyeIcon />}
    </button>
  )
}

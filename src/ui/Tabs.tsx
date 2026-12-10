import { useId, type ReactNode } from 'react'

import type { Accent } from '../domain/accountColor.ts'

/** accent tints the tab when selected (the account it moves money in, ADR-041). */
export type TabOption<T extends string> = { value: T; label: string; accent?: Accent }

type TabsProps<T extends string> = {
  label: string
  tabs: readonly TabOption<T>[]
  value: T
  onChange: (value: T) => void
  /** Content of the selected tab. */
  children: ReactNode
}

/** Segmented control acting as tabs; ← → move between them. */
export function Tabs<T extends string>({ label, tabs, value, onChange, children }: TabsProps<T>) {
  const id = useId()
  const index = tabs.findIndex((tab) => tab.value === value)

  function move(step: number) {
    const next = tabs[(index + step + tabs.length) % tabs.length]
    if (!next) return
    onChange(next.value)
    document.getElementById(`${id}-tab-${next.value}`)?.focus()
  }

  return (
    <div className="tabs">
      <div
        role="tablist"
        aria-label={label}
        className="segmented"
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') move(1)
          else if (event.key === 'ArrowLeft') move(-1)
        }}
      >
        {tabs.map((tab) => {
          const selected = tab.value === value
          return (
            <button
              key={tab.value}
              id={`${id}-tab-${tab.value}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${id}-panel`}
              tabIndex={selected ? 0 : -1}
              className="segmented__option"
              data-accent={tab.accent}
              onClick={() => onChange(tab.value)}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${value}`} className="tabs__panel">
        {children}
      </div>
    </div>
  )
}

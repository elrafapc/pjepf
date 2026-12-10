import { useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BottomNav } from './BottomNav.tsx'
import { FabGasto } from './FabGasto.tsx'
import { HideValuesProvider, HideValuesToggle } from './HideValues.tsx'
import { HeaderSlotsContext } from './headerSlots.ts'
import { HelpIcon, PlusIcon } from './icons.tsx'
import { tabForPath } from './nav.tsx'
import { scrollToTop } from './scrollToTop.ts'
import { TopNav } from './TopNav.tsx'
import { useIsDesktop } from './useIsDesktop.ts'

export type ExpenseSheetState = {
  open: boolean
  onClose: () => void
}

type AppShellProps = {
  children: ReactNode
  /** The "+ Gasto" sheet; the shell owns whether it is open. Kept out of src/ui so the kit never touches data. */
  expenseSheet: (state: ExpenseSheetState) => ReactNode
}

const text = { expense: 'Gasto', help: 'Ajuda' }

/**
 * Around every protected screen. Below 1024px: header (hide-values toggle) + scroll area +
 * BottomNav + FabGasto. From 1024px: a top bar with the logo, nav, "Ajuda", toggle, "+ Gasto" and two slots
 * a screen may fill (month picker, balance pill).
 */
export function AppShell({ children, expenseSheet }: AppShellProps) {
  const { pathname } = useLocation()
  const [adding, setAdding] = useState(false)
  const desktop = useIsDesktop()
  const [month, setMonth] = useState<HTMLElement | null>(null)
  const [aside, setAside] = useState<HTMLElement | null>(null)
  const slots = useMemo(() => (desktop ? { month, aside } : null), [desktop, month, aside])
  const active = tabForPath(pathname)

  return (
    <HideValuesProvider>
        <HeaderSlotsContext.Provider value={slots}>
          <div className={desktop ? 'app-shell app-shell--desktop' : 'app-shell'}>
            {desktop ? (
              <header className="top-bar">
                <div className="top-bar__group">
                  <Link to="/" className="top-bar__logo" onClick={scrollToTop}>
                    PJ<span>&amp;</span>PF
                  </Link>
                  <div ref={setMonth} />
                  <TopNav active={active} />
                </div>
                <div className="top-bar__group">
                  <div ref={setAside} />
                  <a href="/ajuda" target="_blank" rel="noopener noreferrer" className="top-bar__help">
                    <HelpIcon size={20} />
                    {text.help}
                  </a>
                  <HideValuesToggle />
                  <button type="button" className="btn btn--primary top-bar__expense" onClick={() => setAdding(true)}>
                    <PlusIcon size={20} />
                    {text.expense}
                  </button>
                </div>
              </header>
            ) : (
              <header className="app-shell__header">
                <HideValuesToggle />
              </header>
            )}
            <main className="app-shell__main">{children}</main>
            {!desktop && <FabGasto onClick={() => setAdding(true)} />}
            {!desktop && <BottomNav active={active} />}
            {expenseSheet({ open: adding, onClose: () => setAdding(false) })}
          </div>
        </HeaderSlotsContext.Provider>
    </HideValuesProvider>
  )
}

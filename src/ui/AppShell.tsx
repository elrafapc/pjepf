import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { originFrom, trailFor } from '../domain/breadcrumbs.ts'
import { Breadcrumb } from './Breadcrumb.tsx'
import { BreadcrumbContext } from './breadcrumbContext.ts'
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
  /** The bell of both headers; passed in for the same reason. */
  notifications?: ReactNode
  /** "Enviar sugestão", beside "Ajuda" in the top bar (Mais has it on every width). */
  feedback?: ReactNode
}

const text = { expense: 'Gasto', help: 'Ajuda' }

/**
 * Around every protected screen. Below 1024px: header (bell, hide-values toggle) + scroll area +
 * BottomNav + FabGasto. From 1024px: a top bar with the logo, nav, "Ajuda", "Enviar sugestão", bell, toggle, "+ Gasto" and two slots
 * a screen may fill (month picker, balance pill).
 *
 * Every screen starts with its breadcrumb, which sheets repeat. "?abrir=gasto" opens "+ Gasto".
 */
export function AppShell({ children, expenseSheet, notifications, feedback }: AppShellProps) {
  const { pathname, search, state } = useLocation()
  const [params, setParams] = useSearchParams()
  const [adding, setAdding] = useState(false)
  const requested = params.get('abrir') === 'gasto'
  const closeExpense = () => {
    setAdding(false)
    if (!requested) return
    const next = new URLSearchParams(params)
    next.delete('abrir')
    setParams(next, { replace: true, state })
  }
  // The name a detail screen gave its crumb, kept with the path it belongs to.
  const [named, setNamed] = useState<{ path: string; name: string } | null>(null)
  const setName = useCallback((name: string | null) => setNamed(name === null ? null : { path: pathname, name }), [pathname])
  const name = named?.path === pathname ? named.name : undefined
  const breadcrumbs = useMemo(
    () => ({ crumbs: trailFor(pathname, search, name), origin: originFrom(state, pathname), setName }),
    [pathname, search, name, state, setName],
  )
  const desktop = useIsDesktop()
  const [month, setMonth] = useState<HTMLElement | null>(null)
  const [aside, setAside] = useState<HTMLElement | null>(null)
  const slots = useMemo(() => (desktop ? { month, aside } : null), [desktop, month, aside])
  const active = tabForPath(pathname)

  return (
    <HideValuesProvider>
        <HeaderSlotsContext.Provider value={slots}>
          <BreadcrumbContext.Provider value={breadcrumbs}>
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
                    {feedback}
                    {notifications}
                    <HideValuesToggle />
                    <button type="button" className="btn btn--primary top-bar__expense" onClick={() => setAdding(true)}>
                      <PlusIcon size={20} />
                      {text.expense}
                    </button>
                  </div>
                </header>
              ) : (
                <header className="app-shell__header">
                  {notifications}
                  <HideValuesToggle />
                </header>
              )}
              <main className="app-shell__main">
                <Breadcrumb crumbs={breadcrumbs.crumbs} origin={breadcrumbs.origin} />
                {children}
              </main>
              {!desktop && <FabGasto onClick={() => setAdding(true)} />}
              {!desktop && <BottomNav active={active} />}
              {expenseSheet({ open: adding || requested, onClose: closeExpense })}
            </div>
          </BreadcrumbContext.Provider>
        </HeaderSlotsContext.Provider>
    </HideValuesProvider>
  )
}

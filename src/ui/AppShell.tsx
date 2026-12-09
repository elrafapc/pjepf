import { useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { BottomNav } from './BottomNav.tsx'
import { FabGasto } from './FabGasto.tsx'
import { HideValuesProvider, HideValuesToggle } from './HideValues.tsx'
import { tabForPath } from './nav.tsx'

export type ExpenseSheetState = { open: boolean; onClose: () => void }

type AppShellProps = {
  children: ReactNode
  /** The "+ Gasto" sheet; the shell owns whether it is open. Kept out of src/ui so the kit never touches data. */
  expenseSheet: (state: ExpenseSheetState) => ReactNode
}

/** Header (hide-values toggle) + scroll area + BottomNav + FabGasto around every protected screen. */
export function AppShell({ children, expenseSheet }: AppShellProps) {
  const { pathname } = useLocation()
  const [expenseOpen, setExpenseOpen] = useState(false)

  return (
    <HideValuesProvider>
      <div className="app-shell">
        <header className="app-shell__header">
          <HideValuesToggle />
        </header>
        <main className="app-shell__main">{children}</main>
        <FabGasto onClick={() => setExpenseOpen(true)} />
        <BottomNav active={tabForPath(pathname)} />
        {expenseSheet({ open: expenseOpen, onClose: () => setExpenseOpen(false) })}
      </div>
    </HideValuesProvider>
  )
}

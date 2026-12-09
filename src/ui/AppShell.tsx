import { useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { BottomNav } from './BottomNav.tsx'
import { FabGasto } from './FabGasto.tsx'
import { tabForPath } from './nav.tsx'

export type ExpenseSheetState = { open: boolean; onClose: () => void }

type AppShellProps = {
  children: ReactNode
  /** The "+ Gasto" sheet; the shell owns whether it is open. Kept out of src/ui so the kit never touches data. */
  expenseSheet: (state: ExpenseSheetState) => ReactNode
}

/** Scroll area + BottomNav + FabGasto around every protected screen. */
export function AppShell({ children, expenseSheet }: AppShellProps) {
  const { pathname } = useLocation()
  const [expenseOpen, setExpenseOpen] = useState(false)

  return (
    <div className="app-shell">
      <main className="app-shell__main">{children}</main>
      <FabGasto onClick={() => setExpenseOpen(true)} />
      <BottomNav active={tabForPath(pathname)} />
      {expenseSheet({ open: expenseOpen, onClose: () => setExpenseOpen(false) })}
    </div>
  )
}

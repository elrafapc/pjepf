import { useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { BottomNav } from './BottomNav.tsx'
import { BottomSheet } from './BottomSheet.tsx'
import { FabGasto } from './FabGasto.tsx'
import { tabForPath } from './nav.tsx'

const text = {
  newExpense: 'Novo gasto',
  soon: 'O lançamento rápido de gastos chega em breve.',
}

/** Scroll area + BottomNav + FabGasto around every protected screen. */
export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const [expenseOpen, setExpenseOpen] = useState(false)

  return (
    <div className="app-shell">
      <main className="app-shell__main">{children}</main>
      <FabGasto onClick={() => setExpenseOpen(true)} />
      <BottomNav active={tabForPath(pathname)} />
      {/* T11 replaces this placeholder with QuickExpense. */}
      <BottomSheet open={expenseOpen} title={text.newExpense} onClose={() => setExpenseOpen(false)}>
        <p className="t-body tone-neutral">{text.soon}</p>
      </BottomSheet>
    </div>
  )
}

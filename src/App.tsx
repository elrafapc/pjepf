import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { QuickExpense } from './components/QuickExpense.tsx'
import { onAuthChange, type AuthUser } from './data/auth.ts'
import Accounts from './pages/Accounts.tsx'
import BudgetDefaults from './pages/BudgetDefaults.tsx'
import Cards from './pages/Cards.tsx'
import Categories from './pages/Categories.tsx'
import Dashboard from './pages/Dashboard.tsx'
import HouseholdSettings from './pages/HouseholdSettings.tsx'
import Login from './pages/Login.tsx'
import Month from './pages/Month.tsx'
import More from './pages/More.tsx'
import Reports from './pages/Reports.tsx'
import { AppShell } from './ui/AppShell.tsx'
import { formatAmount } from './ui/format.ts'

const text = {
  loading: 'Carregando…',
  expenseSaved: (amount: string, category: string) => `Gasto de ${amount} em ${category} salvo.`,
}

type RedirectState = { from?: string } | null

function RequireAuth({ user, children }: { user: AuthUser | null; children: ReactNode }) {
  const location = useLocation()
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return children
}

function LoginRoute({ user }: { user: AuthUser | null }) {
  const location = useLocation()
  if (user) return <Navigate to={(location.state as RedirectState)?.from ?? '/'} replace />
  return <Login />
}

/**
 * Shell of every protected screen. After a "+ Gasto" is saved, the screen behind it is mounted
 * again, so balances and lists show the new expense.
 */
function ProtectedLayout() {
  const [version, setVersion] = useState(0)
  const [saved, setSaved] = useState('')
  return (
    <AppShell
      expenseSheet={({ open, onClose }) => (
        <QuickExpense
          open={open}
          onClose={onClose}
          onSaved={(expense) => {
            setSaved(text.expenseSaved(formatAmount(expense.amountCents), expense.categoryName))
            setVersion((value) => value + 1)
          }}
        />
      )}
    >
      <p role="status" className="visually-hidden">
        {saved}
      </p>
      <Outlet key={version} />
    </AppShell>
  )
}

export default function App() {
  // undefined = session not resolved yet; null = signed out
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined)

  useEffect(() => onAuthChange(setUser), [])

  if (user === undefined) return <p>{text.loading}</p>

  return (
    <Routes>
      <Route path="/login" element={<LoginRoute user={user} />} />
      <Route
        element={
          <RequireAuth user={user}>
            <ProtectedLayout />
          </RequireAuth>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/mes/:month?" element={<Month />} />
        <Route path="/contas" element={<Accounts />} />
        <Route path="/contas/cartoes/:id" element={<Cards />} />
        <Route path="/relatorios" element={<Reports />} />
        <Route path="/mais" element={<More />} />
        <Route path="/mais/categorias" element={<Categories />} />
        <Route path="/mais/planejamento" element={<BudgetDefaults />} />
        <Route path="/mais/lar" element={<HouseholdSettings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { onAuthChange, type AuthUser } from './data/auth.ts'
import Accounts from './pages/Accounts.tsx'
import Dashboard from './pages/Dashboard.tsx'
import Login from './pages/Login.tsx'
import Month from './pages/Month.tsx'
import More from './pages/More.tsx'
import Reports from './pages/Reports.tsx'
import { AppShell } from './ui/AppShell.tsx'

const text = {
  loading: 'Carregando…',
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
            <AppShell>
              <Outlet />
            </AppShell>
          </RequireAuth>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/mes/:month?" element={<Month />} />
        <Route path="/contas" element={<Accounts />} />
        <Route path="/relatorios" element={<Reports />} />
        <Route path="/mais" element={<More />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { onAuthChange, signOut, type AuthUser } from './data/auth.ts'
import Login from './pages/Login.tsx'

const text = {
  title: 'Finanças',
  loading: 'Carregando…',
  signOut: 'Sair',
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

function Home() {
  return (
    <main>
      <h1>{text.title}</h1>
      <button type="button" onClick={() => void signOut()} style={{ minHeight: 44 }}>
        {text.signOut}
      </button>
    </main>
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
        path="/"
        element={
          <RequireAuth user={user}>
            <Home />
          </RequireAuth>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

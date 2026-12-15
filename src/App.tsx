import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AccessContext, useAccessStatus } from './components/useAccess.ts'
import { AuthorsProvider } from './components/AuthorsProvider.tsx'
import { DismissalsProvider } from './components/DismissalsProvider.tsx'
import { FeedbackButton } from './components/FeedbackButton.tsx'
import { NewVersionBanner } from './components/NewVersionBanner.tsx'
import { NotificationCenter } from './components/NotificationCenter.tsx'
import { QuickExpense, type SavedExpense } from './components/QuickExpense.tsx'
import { useIsAdmin } from './components/useIsAdmin.ts'
import { OnboardingContext, useOnboardingStatus } from './components/useOnboarding.ts'
import { WeeklyBackupProvider } from './components/WeeklyBackup.tsx'
import { onAuthChange, signOut, type AuthUser } from './data/auth.ts'
import { isExpired } from './domain/access.ts'
import { needsOnboarding } from './domain/onboarding.ts'
import AccessExpired from './pages/AccessExpired.tsx'
import Accounts from './pages/Accounts.tsx'
import Admin from './pages/Admin.tsx'
import BudgetDefaults from './pages/BudgetDefaults.tsx'
import Cards from './pages/Cards.tsx'
import Categories from './pages/Categories.tsx'
import Dashboard from './pages/Dashboard.tsx'
import DebtDetail from './pages/DebtDetail.tsx'
import Debts from './pages/Debts.tsx'
import ForgotPassword from './pages/ForgotPassword.tsx'
import Help from './pages/Help.tsx'
import IncomeProfile from './pages/IncomeProfile.tsx'
import Login from './pages/Login.tsx'
import Members from './pages/Members.tsx'
import Month from './pages/Month.tsx'
import More from './pages/More.tsx'
import Renewal from './pages/Renewal.tsx'
import Reports from './pages/Reports.tsx'
import ResetPassword from './pages/ResetPassword.tsx'
import SignUp from './pages/SignUp.tsx'
import Welcome from './pages/Welcome.tsx'
import { AppShell } from './ui/AppShell.tsx'
import { MessageIcon } from './ui/icons.tsx'
import { useMoneyText } from './ui/useMoneyText.ts'
import { useIdleLogout } from './ui/useIdleLogout.ts'

const text = {
  loading: 'Carregando…',
  feedback: 'Enviar sugestão',
  idleSignedOut: 'Sua sessão foi encerrada por inatividade.',
  expenseSaved: (amount: string, category: string) => `Gasto de ${amount} em ${category} salvo.`,
}

/** Announces a saved expense to screen readers; the amount follows hide-values. */
function SavedStatus({ saved }: { saved: { cents: number; category: string } | null }) {
  const money = useMoneyText()
  return (
    <p role="status" className="visually-hidden">
      {saved ? text.expenseSaved(money(saved.cents), saved.category) : ''}
    </p>
  )
}

type RedirectState = { from?: string } | null

function RequireAuth({ user, children }: { user: AuthUser | null; children: ReactNode }) {
  const location = useLocation()
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return children
}

/** /admin exists only for admins (ADR-049); anyone else is sent to Início. */
function RequireAdmin({ children }: { children: ReactNode }) {
  const admin = useIsAdmin()
  if (admin === undefined) return <p className="t-body tone-neutral">{text.loading}</p>
  if (!admin) return <Navigate to="/" replace />
  return children
}

function LoginRoute({ user, notice }: { user: AuthUser | null; notice?: string }) {
  const location = useLocation()
  if (user) return <Navigate to={(location.state as RedirectState)?.from ?? '/'} replace />
  return <Login notice={notice} />
}

/**
 * Shell of every protected screen. After a "+ Gasto" is saved, the screen behind it is mounted
 * again, so balances and lists show the new expense.
 *
 * The founder of a household that was never set up is sent to /boas-vindas (ADR-050). The check
 * does not hold the screen back: households already set up never wait for it.
 *
 * A household whose access ended sees only the expired screen (ADR-054); an admin can still open
 * /admin, to renew it. The database refuses the writes either way.
 */
function ProtectedLayout({ user }: { user: AuthUser }) {
  const [version, setVersion] = useState(0)
  const [saved, setSaved] = useState<{ cents: number; category: string } | null>(null)
  const { pathname } = useLocation()
  const onboarding = useOnboardingStatus(user.id)
  const access = useAccessStatus(user.id)
  if (access?.expiresAt && isExpired(access.expiresAt, new Date()) && !pathname.startsWith('/admin')) {
    return <AccessExpired expiresAt={access.expiresAt} />
  }
  if (needsOnboarding(onboarding ?? null)) return <Navigate to="/boas-vindas" replace />
  return (
    <AccessContext.Provider value={access ?? null}>
      <OnboardingContext.Provider value={onboarding ?? null}>
        <DismissalsProvider userId={user.id}>
          <WeeklyBackupProvider>
            <AuthorsProvider userId={user.id}>
              <AppShell
                notifications={<NotificationCenter version={version} />}
                feedback={
                  <FeedbackButton className="top-bar__help top-bar__feedback">
                    <MessageIcon size={20} />
                    {text.feedback}
                  </FeedbackButton>
                }
                expenseSheet={({ open, onClose }) => (
                  <QuickExpense
                    open={open}
                    onClose={onClose}
                    onSaved={(expense: SavedExpense) => {
                      setSaved({ cents: expense.amountCents, category: expense.categoryName })
                      setVersion((value) => value + 1)
                    }}
                  />
                )}
              >
                <SavedStatus saved={saved} />
                <Outlet key={version} />
              </AppShell>
            </AuthorsProvider>
          </WeeklyBackupProvider>
        </DismissalsProvider>
      </OnboardingContext.Provider>
    </AccessContext.Provider>
  )
}

export default function App() {
  const onHelp = useLocation().pathname === '/ajuda'
  // A tab opened straight on the guide (the top bar's "Ajuda") shows no household data. Its idle
  // timer would sign out the session while the app is in use in another tab (ADR-046).
  const [openedOnHelp] = useState(onHelp)
  // undefined = session not resolved yet; null = signed out
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined)
  // Set when the idle timer ended the session, so Login can say why (ADR-028).
  const [idleSignedOut, setIdleSignedOut] = useState(false)

  useEffect(
    () =>
      onAuthChange((next) => {
        setUser(next)
        if (next) setIdleSignedOut(false)
      }),
    [],
  )

  useIdleLogout(() => {
    setIdleSignedOut(true)
    void (async () => {
      try {
        await signOut()
      } catch {
        // Offline: the local session is dropped by the next auth event.
      }
    })()
  }, Boolean(user) && !(openedOnHelp && onHelp))

  // The guide is public, so it does not wait for the session.
  if (user === undefined && !onHelp) return <p>{text.loading}</p>

  return (
    <>
      <NewVersionBanner />
      <Routes>
        <Route path="/ajuda" element={<Help />} />
        <Route path="/cadastro" element={user ? <Navigate to="/" replace /> : <SignUp />} />
        <Route path="/esqueci-senha" element={user ? <Navigate to="/" replace /> : <ForgotPassword />} />
        <Route path="/redefinir-senha" element={<ResetPassword user={user ?? null} />} />
        <Route path="/login" element={<LoginRoute user={user ?? null} notice={idleSignedOut ? text.idleSignedOut : undefined} />} />
        <Route
          path="/boas-vindas"
          element={<RequireAuth user={user ?? null}>{user && <Welcome user={user} />}</RequireAuth>}
        />
        <Route
          element={<RequireAuth user={user ?? null}>{user && <ProtectedLayout user={user} />}</RequireAuth>}
        >
          <Route path="/" element={<Dashboard />} />
          <Route path="/mes/:month?" element={<Month />} />
          <Route path="/contas" element={<Accounts />} />
          <Route path="/contas/cartoes/:id" element={<Cards />} />
          <Route path="/relatorios" element={<Reports />} />
          <Route path="/mais" element={<More />} />
          <Route path="/mais/dividas" element={<Debts />} />
          <Route path="/mais/dividas/:id" element={<DebtDetail />} />
          <Route path="/mais/categorias" element={<Categories />} />
          <Route path="/mais/planejamento" element={<BudgetDefaults />} />
          <Route path="/mais/perfil" element={<IncomeProfile />} />
          <Route path="/mais/membros" element={<Members />} />
          <Route path="/renovacao" element={<Renewal />} />
          <Route
            path="/admin"
            element={
              <RequireAdmin>
                <Admin />
              </RequireAdmin>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}

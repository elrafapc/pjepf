import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthUser } from './data/auth.ts'

let emit: (user: AuthUser | null) => void = () => {}
const signOut = vi.fn()

vi.mock('./data/auth.ts', () => ({
  onAuthChange: (cb: (user: AuthUser | null) => void) => {
    emit = cb
    return () => {}
  },
  signIn: vi.fn(),
  signOut: () => signOut(),
}))

// The home page and Categories are stand-ins here: they only report how often they mounted.
const mounts = vi.hoisted(() => ({ home: 0 }))
vi.mock('./pages/Dashboard.tsx', async () => {
  const { useEffect } = await import('react')
  return {
    default: function Home() {
      useEffect(() => {
        mounts.home++
      }, [])
      return <h1>Início</h1>
    },
  }
})
vi.mock('./pages/Categories.tsx', () => ({ default: () => <h1>Categorias</h1> }))
vi.mock('./pages/Admin.tsx', () => ({ default: () => <h1>Admin</h1> }))
const isAdmin = vi.hoisted(() => vi.fn())
vi.mock('./data/admin.ts', () => ({ isAdmin: () => isAdmin() }))
// Onboarding (ADR-050): the status the layout reads, and a stand-in for /boas-vindas.
const onboardingStatus = vi.hoisted(() => vi.fn())
vi.mock('./data/onboarding.ts', () => ({ getOnboardingStatus: (userId: string) => onboardingStatus(userId) }))
vi.mock('./pages/Welcome.tsx', () => ({ default: () => <h1>Boas-vindas</h1> }))
vi.mock('./components/QuickExpense.tsx', () => ({
  QuickExpense: ({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (e: { amountCents: number; categoryName: string }) => void }) =>
    open ? (
      <div role="dialog" aria-label="Novo gasto">
        <button
          type="button"
          onClick={() => {
            onSaved({ amountCents: 4_590, categoryName: 'Farmácia' })
            onClose()
          }}
        >
          Salvar gasto
        </button>
      </div>
    ) : null,
}))

// Access periods (ADR-054): the household's expiry, and stand-ins for the screens it leads to.
const accessStatus = vi.hoisted(() => vi.fn())
const listMembers = vi.hoisted(() => vi.fn(async () => []))
vi.mock('./data/members.ts', () => ({ listMembers, listMemberInvites: async () => [] }))
vi.mock('./data/access.ts', () => ({ getAccess: () => accessStatus() }))
vi.mock('./pages/AccessExpired.tsx', () => ({ default: ({ expiresAt }: { expiresAt: string }) => <h1>Acesso terminou {expiresAt}</h1> }))
vi.mock('./pages/ResetPassword.tsx', () => ({ default: () => <h1>Criar nova senha</h1> }))

vi.mock('./data/preferences.ts', () => ({ getDismissed: async () => [], saveDismissed: async () => {} }))

const { default: App } = await import('./App.tsx')
const { RETRY_DELAYS_MS } = await import('./components/useRetry.ts')

/** The nav bar's own links: the breadcrumb repeats the screen names. */
const nav = () => within(screen.getByRole('navigation', { name: 'Principal' }))

const user: AuthUser = { id: 'u1', email: 'a@example.com' }

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  signOut.mockReset()
  isAdmin.mockReset()
  isAdmin.mockResolvedValue(false)
  onboardingStatus.mockReset()
  onboardingStatus.mockResolvedValue(null)
  accessStatus.mockReset()
  accessStatus.mockResolvedValue(null)
  mounts.home = 0
})

afterEach(() => {
  vi.restoreAllMocks()
})

const status = (over: Record<string, unknown> = {}) => ({
  householdId: 'h1',
  done: false,
  skipped: false,
  founder: true,
  displayName: null,
  ...over,
})

describe('onboarding redirect (ADR-050)', () => {
  it('sends the founder of a household not set up yet to /boas-vindas', async () => {
    onboardingStatus.mockResolvedValue(status())
    renderAt('/')
    act(() => emit(user))
    expect(await screen.findByRole('heading', { level: 1, name: 'Boas-vindas' })).toBeInTheDocument()
    expect(onboardingStatus).toHaveBeenCalledWith('u1')
  })

  it.each([
    ['a household already set up', status({ done: true })],
    ['a household that chose "Fazer depois"', status({ done: true, skipped: true })],
    ['a member who joined an existing household', status({ founder: false })],
    ['a user without a household (an admin)', null],
  ])('never redirects %s', async (_, value) => {
    onboardingStatus.mockResolvedValue(value)
    renderAt('/mais')
    act(() => emit(user))
    await act(async () => {})
    expect(screen.getByRole('heading', { level: 1, name: 'Mais' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Boas-vindas' })).not.toBeInTheDocument()
  })

  it('an invited member opens Membros, with the members loaded for "por <nome>" (ADR-057)', async () => {
    onboardingStatus.mockResolvedValue(status({ founder: false }))
    renderAt('/mais/membros')
    act(() => emit(user))
    expect(await screen.findByRole('heading', { level: 1, name: 'Membros' })).toBeInTheDocument()
    expect(listMembers).toHaveBeenCalled()
  })

  it('a failed check never locks the user out', async () => {
    onboardingStatus.mockRejectedValue(new Error('offline'))
    renderAt('/mais')
    act(() => emit(user))
    await act(async () => {})
    expect(screen.getByRole('heading', { level: 1, name: 'Mais' })).toBeInTheDocument()
  })

  // Regression: one failed check (a deploy racing `db push`, offline) used to skip the onboarding
  // for the rest of the session, with nothing logged.
  it('asks again after a failed check and then redirects the founder', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    onboardingStatus.mockRejectedValueOnce(new Error('column households.onboarding_done does not exist'))
    onboardingStatus.mockResolvedValue(status())
    renderAt('/mais')
    act(() => emit(user))
    await act(async () => {})
    expect(screen.getByRole('heading', { level: 1, name: 'Mais' })).toBeInTheDocument()
    expect(logged).toHaveBeenCalled()
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(await screen.findByRole('heading', { level: 1, name: 'Boas-vindas' })).toBeInTheDocument()
    expect(onboardingStatus).toHaveBeenCalledTimes(2)
  })

  it('retries a failed check on its own, without focus', async () => {
    vi.useFakeTimers()
    try {
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      onboardingStatus.mockRejectedValueOnce(new Error('offline'))
      onboardingStatus.mockResolvedValue(status())
      renderAt('/mais')
      act(() => emit(user))
      await act(async () => {})
      expect(onboardingStatus).toHaveBeenCalledTimes(1)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0]!)
      })
      expect(onboardingStatus).toHaveBeenCalledTimes(2)
      expect(screen.getByRole('heading', { level: 1, name: 'Boas-vindas' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('protects /boas-vindas', () => {
    renderAt('/boas-vindas')
    act(() => emit(null))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
  })
})

describe('access periods (ADR-054)', () => {
  const PAST = '2026-01-05T12:00:00Z'

  it('a household whose access ended sees only the expired screen', async () => {
    accessStatus.mockResolvedValue({ householdId: 'h1', expiresAt: PAST })
    renderAt('/mes')
    act(() => emit(user))
    expect(await screen.findByRole('heading', { name: `Acesso terminou ${PAST}` })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument()
  })

  it('the expired screen comes before the onboarding', async () => {
    accessStatus.mockResolvedValue({ householdId: 'h1', expiresAt: PAST })
    onboardingStatus.mockResolvedValue(status())
    renderAt('/')
    act(() => emit(user))
    expect(await screen.findByRole('heading', { name: `Acesso terminou ${PAST}` })).toBeInTheDocument()
  })

  it('an admin of an expired household can still open /admin', async () => {
    accessStatus.mockResolvedValue({ householdId: 'h1', expiresAt: PAST })
    isAdmin.mockResolvedValue(true)
    renderAt('/admin')
    act(() => emit(user))
    expect(await screen.findByRole('heading', { level: 1, name: 'Admin' })).toBeInTheDocument()
  })

  it.each([
    ['an expiry ahead', '2099-01-01T00:00:00Z'],
    ['no expiry', null],
  ])('a household with %s uses the app', async (_, expiresAt) => {
    accessStatus.mockResolvedValue({ householdId: 'h1', expiresAt })
    renderAt('/')
    act(() => emit(user))
    await act(async () => {})
    expect(screen.getByRole('heading', { level: 1, name: 'Início' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Acesso terminou/ })).not.toBeInTheDocument()
  })
})

describe('password reset routes', () => {
  it('"Esqueci minha senha" is reachable signed out', () => {
    renderAt('/esqueci-senha')
    act(() => emit(null))
    expect(screen.getByRole('heading', { name: 'Esqueci minha senha' })).toBeInTheDocument()
  })

  it('/redefinir-senha opens signed out and signed in', () => {
    renderAt('/redefinir-senha')
    act(() => emit(user))
    expect(screen.getByRole('heading', { name: 'Criar nova senha' })).toBeInTheDocument()
  })
})

describe('App', () => {
  it('routes /admin for an admin (ADR-049)', async () => {
    isAdmin.mockResolvedValue(true)
    renderAt('/admin')
    act(() => emit(user))
    expect(await screen.findByRole('heading', { level: 1, name: 'Admin' })).toBeInTheDocument()
  })

  it('sends anyone else from /admin to Início', async () => {
    renderAt('/admin')
    act(() => emit(user))
    expect(await screen.findByRole('heading', { level: 1, name: 'Início' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Admin' })).not.toBeInTheDocument()
  })

  it.each([
    ['before the session is known', false],
    ['signed out', true],
  ])('shows the guide at /ajuda without a session (%s)', (_, resolved) => {
    renderAt('/ajuda')
    if (resolved) act(() => emit(null))
    expect(screen.getByRole('heading', { level: 1, name: 'Guia do PJ&PF' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Sumário' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Entrar' })).not.toBeInTheDocument()
  })

  it('a tab opened on the guide never signs the session out for being idle', () => {
    vi.useFakeTimers()
    try {
      renderAt('/ajuda')
      act(() => emit(user))
      act(() => vi.advanceTimersByTime(60 * 60 * 1000))
      expect(signOut).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('signs out after 15 minutes idle and tells why on Login', () => {
    vi.useFakeTimers()
    try {
      renderAt('/')
      act(() => emit(user))
      expect(screen.getByRole('heading', { name: 'Início' })).toBeInTheDocument()
      act(() => vi.advanceTimersByTime(15 * 60 * 1000))
      expect(signOut).toHaveBeenCalledTimes(1)
      act(() => emit(null))
      expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
      expect(screen.getByText('Sua sessão foi encerrada por inatividade.')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows loading until the session is resolved', () => {
    renderAt('/')
    expect(screen.getByText('Carregando…')).toBeInTheDocument()
  })

  it('redirects a signed-out visitor from a protected route to Login', () => {
    renderAt('/')
    act(() => emit(null))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sair' })).not.toBeInTheDocument()
  })

  it('shows the home screen inside the app shell when a session exists (e.g. after reload)', () => {
    renderAt('/')
    act(() => emit(user))
    expect(screen.getByRole('heading', { level: 1, name: 'Início' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gasto' })).toBeInTheDocument()
    expect(nav().getByRole('link', { name: 'Início' })).toHaveAttribute('aria-current', 'page')
  })

  it('links the bottom nav to the Month page', () => {
    renderAt('/')
    act(() => emit(user))
    expect(nav().getByRole('link', { name: 'Mês' })).toHaveAttribute('href', '/mes')
  })

  it.each([
    ['/contas', 'Contas'],
    ['/relatorios', 'Relatórios'],
    ['/mais', 'Mais'],
  ])('renders %s inside the app shell with its tab active', (path, title) => {
    renderAt(path)
    act(() => emit(user))
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
    expect(nav().getByRole('link', { name: title })).toHaveAttribute('aria-current', 'page')
  })

  it.each(['/contas', '/relatorios', '/mais'])('protects %s', (path) => {
    renderAt(path)
    act(() => emit(null))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Principal' })).not.toBeInTheDocument()
  })

  it('protects the Month page', () => {
    renderAt('/mes/2026-03')
    act(() => emit(null))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
  })

  it('sends a signed-in user away from /login', () => {
    renderAt('/login')
    act(() => emit(user))
    expect(screen.getByRole('heading', { level: 1, name: 'Início' })).toBeInTheDocument()
  })

  it('signs out from Mais and returns to Login', () => {
    renderAt('/mais')
    act(() => emit(user))
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))
    expect(signOut).toHaveBeenCalled()
    act(() => emit(null))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
  })

  it('"+ Gasto" opens the new expense sheet; saving announces it and refreshes the screen', () => {
    renderAt('/')
    act(() => emit(user))
    expect(mounts.home).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: 'Gasto' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar gasto' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Gasto de R$ 45,90 em Farmácia salvo.')
    expect(mounts.home).toBe(2)
  })

  it('opens Categorias under Mais, protected', () => {
    renderAt('/mais/categorias')
    act(() => emit(user))
    expect(screen.getByRole('heading', { level: 1, name: 'Categorias' })).toBeInTheDocument()
    expect(nav().getByRole('link', { name: 'Mais' })).toHaveAttribute('aria-current', 'page')
  })

  it('protects Categorias', () => {
    renderAt('/mais/categorias')
    act(() => emit(null))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
  })
})

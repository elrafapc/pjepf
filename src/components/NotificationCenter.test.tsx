import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SetupFacts } from '../domain/setup.ts'

const api = vi.hoisted(() => ({ getSetupFacts: vi.fn(), getBackupState: vi.fn(), saved: [] as string[] }))
const adminApi = vi.hoisted(() => ({ isAdmin: vi.fn(), countNewFeedback: vi.fn() }))
vi.mock('../data/admin.ts', () => ({ isAdmin: adminApi.isAdmin }))
vi.mock('../data/feedback.ts', () => ({ countNewFeedback: adminApi.countNewFeedback }))
vi.mock('../data/setup.ts', () => ({ getSetupFacts: api.getSetupFacts }))
vi.mock('../data/preferences.ts', () => ({
  getDismissed: async () => api.saved,
  saveDismissed: async (ids: string[]) => {
    api.saved = [...ids]
  },
}))
vi.mock('../data/backup.ts', async (original) => ({
  ...(await original<typeof import('../data/backup.ts')>()),
  getBackupState: api.getBackupState,
  isDriveConfigured: () => false,
}))

const { NotificationCenter } = await import('./NotificationCenter.tsx')
const { DismissalsProvider } = await import('./DismissalsProvider.tsx')
const { WeeklyBackupProvider } = await import('./WeeklyBackup.tsx')
const { OnboardingContext } = await import('./useOnboarding.ts')
const { AccessContext } = await import('./useAccess.ts')

const DONE: SetupFacts = {
  checkingBalanceSet: true,
  cardIds: ['card'],
  cardsHaveEntries: true,
  hasFixedExpense: true,
  hasSavingsBox: true,
  hasDailyExpense: true,
}
/** Two steps open. */
const OPEN: SetupFacts = { ...DONE, checkingBalanceSet: false, hasFixedExpense: false }

const today = (day: number) => new Date(2026, 11, day, 12)

function viewport(width: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: width >= Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity),
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

function backupState(householdCreatedAt: Date) {
  api.getBackupState.mockResolvedValue({
    householdId: 'h1',
    householdCreatedAt: householdCreatedAt.toISOString(),
    lastBackupAt: null,
    driveFolderId: null,
    driveConnected: false,
  })
}

function Where() {
  const { pathname, search, state } = useLocation()
  return (
    <p data-testid="where" data-origin={(state as { origin?: { label: string } } | null)?.origin?.label}>
      {pathname + search}
    </p>
  )
}

function renderCenter({ skipped = false, household = true, expiresAt = null as string | null } = {}) {
  return render(
    <MemoryRouter>
      <AccessContext.Provider value={household ? { householdId: 'h1', expiresAt } : null}>
      <OnboardingContext.Provider
        value={household ? { householdId: 'h1', done: true, skipped, founder: true, displayName: null } : null}
      >
        <DismissalsProvider userId="u1">
          <WeeklyBackupProvider>
            <NotificationCenter />
            <Where />
          </WeeklyBackupProvider>
        </DismissalsProvider>
      </OnboardingContext.Provider>
      </AccessContext.Provider>
    </MemoryRouter>,
  )
}

const bell = () => screen.getByRole('button', { name: /^Pendências/ })
const panel = () => within(screen.getByRole('dialog', { name: 'Pendências' }))
const entry = (title: string) => within(panel().getByRole('listitem', { name: title }))
const badge = () => bell().querySelector('.bell__badge')
const counted = (name: string) => screen.findByRole('button', { name })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: today(11) })
  api.saved = []
  adminApi.isAdmin.mockReset()
  adminApi.isAdmin.mockResolvedValue(false)
  adminApi.countNewFeedback.mockReset()
  adminApi.countNewFeedback.mockResolvedValue(0)
  api.getSetupFacts.mockReset()
  api.getSetupFacts.mockResolvedValue(OPEN)
  api.getBackupState.mockReset()
  backupState(new Date(2026, 0, 1))
  viewport(1280)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 })
})

describe('"Pendências"', () => {
  describe('new messages (ADR-055)', () => {
    beforeEach(() => {
      api.getSetupFacts.mockResolvedValue(DONE)
      viewport(390)
    })

    it.each([
      [1, '1 mensagem nova'],
      [3, '3 mensagens novas'],
    ])('tells an admin, even without a household, about %i', async (count, title) => {
      adminApi.isAdmin.mockResolvedValue(true)
      adminApi.countNewFeedback.mockResolvedValue(count)
      renderCenter({ household: false })
      await counted('Pendências: 1 item')
      fireEvent.click(bell())
      expect(entry(title).getByRole('link', { name: 'Ver mensagens' })).toHaveAttribute('href', '/admin#mensagens')
    })

    it('lists nothing at zero or when the count fails', async () => {
      adminApi.isAdmin.mockResolvedValue(true)
      const first = renderCenter()
      await waitFor(() => expect(adminApi.countNewFeedback).toHaveBeenCalled())
      await act(async () => {})
      expect(badge()).toBeNull()
      first.unmount()
      adminApi.countNewFeedback.mockRejectedValue(new Error('offline'))
      renderCenter()
      await act(async () => {})
      expect(badge()).toBeNull()
    })

    it('never asks for someone who is not an admin', async () => {
      adminApi.countNewFeedback.mockResolvedValue(3)
      renderCenter()
      await waitFor(() => expect(adminApi.isAdmin).toHaveBeenCalled())
      await act(async () => {})
      expect(adminApi.countNewFeedback).not.toHaveBeenCalled()
      expect(badge()).toBeNull()
    })
  })

  it('lists the end of the access in its last week, first, linking to the renewal (ADR-054)', async () => {
    api.getSetupFacts.mockResolvedValue(DONE)
    viewport(390)
    renderCenter({ expiresAt: new Date(2026, 11, 16, 9).toISOString() })
    await counted('Pendências: 1 item')
    fireEvent.click(bell())
    const item = entry('Seu acesso termina em 5 dias')
    fireEvent.click(item.getByRole('link', { name: 'Solicitar renovação' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/renovacao')
  })

  it('says nothing about the access before its last week or without an expiry', async () => {
    api.getSetupFacts.mockResolvedValue(DONE)
    viewport(390)
    renderCenter({ expiresAt: new Date(2026, 11, 25, 9).toISOString() })
    await waitFor(() => expect(api.getSetupFacts).toHaveBeenCalled())
    await act(async () => {})
    expect(badge()).toBeNull()
  })

  it('counts the open items on the bell: first steps and the backup', async () => {
    renderCenter()
    await counted('Pendências: 3 itens')
    expect(badge()).toHaveTextContent('3')
    fireEvent.click(bell())
    expect(panel().getAllByRole('listitem')).toHaveLength(3)
  })

  it('has no badge when nothing is open', async () => {
    api.getSetupFacts.mockResolvedValue(DONE)
    viewport(390)
    renderCenter()
    await waitFor(() => expect(api.getSetupFacts).toHaveBeenCalled())
    await act(async () => {})
    expect(bell()).toHaveAccessibleName('Pendências')
    expect(badge()).toBeNull()
    fireEvent.click(bell())
    expect(panel().getByText('✓ Nenhuma pendência.')).toBeInTheDocument()
  })

  it('on a phone is a sheet without the backup reminder', async () => {
    viewport(390)
    renderCenter()
    await counted('Pendências: 2 itens')
    fireEvent.click(bell())
    expect(screen.getByRole('dialog', { name: 'Pendências' })).toHaveAttribute('data-layout', 'bottom')
    expect(panel().queryByText('Fazer o backup da semana')).not.toBeInTheDocument()
  })

  it('on a computer is a popover that Esc closes', async () => {
    renderCenter()
    await counted('Pendências: 3 itens')
    fireEvent.click(bell())
    expect(screen.getByRole('dialog', { name: 'Pendências' })).toHaveClass('bell__popover')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(bell()).toHaveFocus()
  })

  it('gives a new household no backup reminder in its first week', async () => {
    backupState(today(5))
    renderCenter()
    await counted('Pendências: 2 itens')
    await act(async () => {})
    fireEvent.click(bell())
    expect(panel().queryByText('Fazer o backup da semana')).not.toBeInTheDocument()
  })

  it('shows no first steps to a user without a household', async () => {
    renderCenter({ household: false })
    await counted('Pendências: 1 item')
  })

  it('"Lembrar em 1 semana" hides the item for 7 days', async () => {
    const first = renderCenter()
    await counted('Pendências: 3 itens')
    fireEvent.click(bell())
    fireEvent.click(entry('Fazer o backup da semana').getByRole('button', { name: 'Lembrar em 1 semana' }))
    expect(bell()).toHaveAccessibleName('Pendências: 2 itens')
    expect(api.saved).toEqual(['snooze:backup@2026-12-18'])
    first.unmount()

    vi.setSystemTime(today(17))
    const sixth = renderCenter()
    await counted('Pendências: 2 itens')
    sixth.unmount()

    vi.setSystemTime(today(18))
    renderCenter()
    await counted('Pendências: 3 itens')
  })

  it('"Não mostrar mais" is only for first steps, and stays', async () => {
    const first = renderCenter()
    await counted('Pendências: 3 itens')
    fireEvent.click(bell())
    expect(entry('Fazer o backup da semana').queryByRole('button', { name: 'Não mostrar mais' })).not.toBeInTheDocument()
    fireEvent.click(entry('Lançar as despesas fixas').getByRole('button', { name: 'Não mostrar mais' }))
    expect(bell()).toHaveAccessibleName('Pendências: 2 itens')
    first.unmount()
    vi.setSystemTime(new Date(2027, 5, 1))
    renderCenter()
    await counted('Pendências: 2 itens')
  })

  it('shows no first step to whoever had dismissed the old card', async () => {
    api.saved = ['first-steps']
    renderCenter()
    await counted('Pendências: 1 item')
  })

  it.each([
    ['Montar meu plano', 'Ir para as boas-vindas', '/boas-vindas'],
    ['Informar o saldo da conta corrente', 'Ir para Contas', '/contas?abrir=saldo'],
    ['Cadastrar seus cartões', 'Ir para Contas', '/contas?abrir=cartao'],
    ['Lançar as despesas fixas', 'Ir para Saídas', '/mes/2026-12?aba=saidas&abrir=fixa'],
    ['Criar uma caixinha', 'Ir para Contas', '/contas?abrir=caixinha'],
    ['Lançar o primeiro gasto', 'Fazer agora', '/?abrir=gasto'],
  ])('"%s" leads to its screen and closes the panel', async (title, action, to) => {
    api.getSetupFacts.mockResolvedValue({
      checkingBalanceSet: false,
      cardIds: [],
      cardsHaveEntries: false,
      hasFixedExpense: false,
      hasSavingsBox: false,
      hasDailyExpense: false,
    })
    renderCenter({ skipped: true })
    await counted('Pendências: 7 itens')
    fireEvent.click(bell())
    fireEvent.click(entry(title).getByRole('link', { name: action }))
    expect(screen.getByTestId('where')).toHaveTextContent(to)
    expect(screen.getByTestId('where')).toHaveAttribute('data-origin', 'Início')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens the video in a new tab and counts it as watched', async () => {
    vi.stubEnv('VITE_INTRO_VIDEO_URL', 'https://example.com/video')
    api.getSetupFacts.mockResolvedValue(DONE)
    renderCenter()
    await counted('Pendências: 2 itens')
    fireEvent.click(bell())
    const link = entry('Assistir ao vídeo de 2 minutos').getByRole('link', { name: 'Fazer agora' })
    expect(link).toHaveAttribute('href', 'https://example.com/video')
    expect(link).toHaveAttribute('target', '_blank')
    fireEvent.click(link)
    expect(api.saved).toContain('video-watched')
    expect(bell()).toHaveAccessibleName('Pendências: 1 item')
  })

  it('"Fazer agora" on the backup opens "Backup semanal"', async () => {
    renderCenter()
    await counted('Pendências: 3 itens')
    fireEvent.click(bell())
    fireEvent.click(entry('Fazer o backup da semana').getByRole('button', { name: 'Fazer agora' }))
    expect(screen.getByRole('dialog', { name: 'Backup semanal' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Pendências' })).not.toBeInTheDocument()
  })

  it('reads the steps again when opened, so what was just done leaves the list', async () => {
    renderCenter()
    await counted('Pendências: 3 itens')
    api.getSetupFacts.mockResolvedValue(DONE)
    fireEvent.click(bell())
    await counted('Pendências: 1 item')
  })
})

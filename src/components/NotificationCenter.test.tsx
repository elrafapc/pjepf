import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SetupFacts } from '../domain/setup.ts'

const api = vi.hoisted(() => ({ getSetupFacts: vi.fn(), getBackupState: vi.fn(), saved: [] as string[] }))
const adminApi = vi.hoisted(() => ({ isAdmin: vi.fn(), countNewFeedback: vi.fn() }))
const fundApi = vi.hoisted(() => ({ syncEmergencyFund: vi.fn(), seen: new Set<() => void>() }))
const yieldApi = vi.hoisted(() => ({ listBoxesDueForYield: vi.fn() }))
vi.mock('../data/emergencyFund.ts', () => ({
  syncEmergencyFund: fundApi.syncEmergencyFund,
  onSuggestionSeen: (listener: () => void) => {
    fundApi.seen.add(listener)
    return () => fundApi.seen.delete(listener)
  },
}))
const membersApi = vi.hoisted(() => ({ listMemberInvites: vi.fn() }))
vi.mock('../data/yields.ts', () => yieldApi)
vi.mock('../data/members.ts', () => membersApi)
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
const { NOTICE_SOURCES } = await import('./notices.ts')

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
  fundApi.syncEmergencyFund.mockReset()
  fundApi.syncEmergencyFund.mockResolvedValue({ lastNotified: null, suggestionCents: 0, months: 6, box: null })
  membersApi.listMemberInvites.mockReset()
  membersApi.listMemberInvites.mockResolvedValue([])
  yieldApi.listBoxesDueForYield.mockReset()
  yieldApi.listBoxesDueForYield.mockResolvedValue([])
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

    it('a snooze ends early when there are more messages than when it was made', async () => {
      adminApi.isAdmin.mockResolvedValue(true)
      adminApi.countNewFeedback.mockResolvedValue(2)
      const first = renderCenter()
      await counted('Pendências: 1 item')
      fireEvent.click(bell())
      fireEvent.click(entry('2 mensagens novas').getByRole('button', { name: 'Lembrar em 1 semana' }))
      await waitFor(() => expect(badge()).toBeNull())
      first.unmount()

      const same = renderCenter()
      await act(async () => {})
      expect(badge()).toBeNull()
      same.unmount()

      adminApi.countNewFeedback.mockResolvedValue(3)
      renderCenter()
      await counted('Pendências: 1 item')
      fireEvent.click(bell())
      expect(entry('3 mensagens novas')).toBeTruthy()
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

  describe('emergency fund suggestion (P-9)', () => {
    const state = (extra: object = {}) => ({
      lastNotified: { suggestionCents: 1_000_000, at: today(11).toISOString().replace('2026-12', '2026-10'), months: 6 },
      suggestionCents: 1_200_000,
      months: 6,
      box: { goalCents: 1_200_000, followSuggestion: true },
      ...extra,
    })
    const TITLE = 'A sugestão da reserva subiu 20%'

    beforeEach(() => {
      api.getSetupFacts.mockResolvedValue(DONE)
      viewport(390)
      fundApi.syncEmergencyFund.mockResolvedValue(state())
    })

    it('says direction, percent, reason and that the goal was updated, and leads to the sheet', async () => {
      renderCenter()
      await counted('Pendências: 1 item')
      fireEvent.click(bell())
      const item = entry(TITLE)
      expect(item.getByText(/porque seu custo mensal subiu 20%\. A meta da sua reserva foi atualizada/)).toHaveTextContent(
        'De R$ 10.000,00 para R$ 12.000,00',
      )
      expect(item.getByRole('button', { name: 'Lembrar em 1 semana' })).toBeInTheDocument()
      expect(item.queryByRole('button', { name: 'Não mostrar mais' })).not.toBeInTheDocument()
      fireEvent.click(item.getByRole('link', { name: 'Ver sugestão' }))
      expect(screen.getByTestId('where')).toHaveTextContent('/contas?abrir=fundo')
    })

    it('says when the goal did not change, or there is no box', async () => {
      fundApi.syncEmergencyFund.mockResolvedValue(state({ box: { goalCents: 500, followSuggestion: false } }))
      const first = renderCenter()
      await counted('Pendências: 1 item')
      fireEvent.click(bell())
      expect(entry(TITLE).getByText(/A meta da sua reserva não mudou/)).toBeInTheDocument()
      first.unmount()
      fundApi.syncEmergencyFund.mockResolvedValue(state({ box: null }))
      renderCenter()
      await counted('Pendências: 1 item')
      fireEvent.click(bell())
      expect(entry(TITLE).getByText(/ainda não tem uma caixinha de reserva/)).toBeInTheDocument()
    })

    it('stays quiet under 10% or before 30 days', async () => {
      fundApi.syncEmergencyFund.mockResolvedValue(state({ suggestionCents: 1_090_000 }))
      const first = renderCenter()
      await waitFor(() => expect(fundApi.syncEmergencyFund).toHaveBeenCalled())
      await act(async () => {})
      expect(badge()).toBeNull()
      first.unmount()
      fundApi.syncEmergencyFund.mockResolvedValue(
        state({ lastNotified: { suggestionCents: 1_000_000, at: today(1).toISOString(), months: 6 } }),
      )
      renderCenter()
      await act(async () => {})
      expect(badge()).toBeNull()
    })

    it('leaves once the sheet counted it as seen', async () => {
      renderCenter()
      await counted('Pendências: 1 item')
      fundApi.syncEmergencyFund.mockResolvedValue(
        state({ lastNotified: { suggestionCents: 1_200_000, at: today(11).toISOString(), months: 6 } }),
      )
      act(() => fundApi.seen.forEach((listener) => listener()))
      await counted('Pendências')
    })

    it('snoozes for 7 days', async () => {
      const first = renderCenter()
      await counted('Pendências: 1 item')
      fireEvent.click(bell())
      fireEvent.click(entry(TITLE).getByRole('button', { name: 'Lembrar em 1 semana' }))
      expect(api.saved).toEqual(['snooze:emergency-fund@2026-12-18'])
      first.unmount()
      vi.setSystemTime(today(18))
      renderCenter()
      await counted('Pendências: 1 item')
    })
  })

  describe('yield reminder (P-9)', () => {
    beforeEach(() => {
      api.getSetupFacts.mockResolvedValue(DONE)
      viewport(390)
      yieldApi.listBoxesDueForYield.mockResolvedValue([
        { id: 'box-1', name: 'Reserva' },
        { id: 'box-2', name: 'Viagem' },
      ])
    })

    it('is one item naming the boxes, opening the first (stalest) one', async () => {
      renderCenter()
      await counted('Pendências: 1 item')
      fireEvent.click(bell())
      const item = entry('Atualize o saldo das suas caixinhas')
      expect(item.getByText(/Reserva, Viagem/)).toBeInTheDocument()
      fireEvent.click(item.getByRole('link', { name: 'Atualizar saldo' }))
      expect(screen.getByTestId('where')).toHaveTextContent('/contas?abrir=saldo-caixinha:box-1')
    })

    it('snoozes for 7 days', async () => {
      const first = renderCenter()
      await counted('Pendências: 1 item')
      fireEvent.click(bell())
      fireEvent.click(entry('Atualize o saldo das suas caixinhas').getByRole('button', { name: 'Lembrar em 1 semana' }))
      expect(bell()).toHaveAccessibleName('Pendências')
      first.unmount()
      vi.setSystemTime(today(18))
      renderCenter()
      await counted('Pendências: 1 item')
    })
  })

  describe('pending member invites (ADR-057)', () => {
    const invite = (email: string, day: number, extra: Record<string, unknown> = {}) => ({
      code: `CODE${day}`,
      email,
      createdAt: new Date(2026, 11, day).toISOString(),
      status: 'pending',
      isMine: true,
      ...extra,
    })
    beforeEach(() => {
      api.getSetupFacts.mockResolvedValue(DONE)
      viewport(390)
    })

    it('reminds whoever invited after 7 days unused, leading to Membros', async () => {
      membersApi.listMemberInvites.mockResolvedValue([invite('bia@example.com', 4)])
      renderCenter()
      await counted('Pendências: 1 item')
      fireEvent.click(bell())
      const item = entry('Convite pendente')
      expect(item.getByText(/bia@example\.com ainda não usou o convite que você criou há 7 dias/)).toBeInTheDocument()
      expect(item.getByRole('link', { name: 'Ver convites' })).toHaveAttribute('href', '/mais/membros')
    })

    it.each([
      ['a recent one', invite('bia@example.com', 5)],
      ['one made by someone else', invite('bia@example.com', 1, { isMine: false })],
      ['a used one', invite('bia@example.com', 1, { status: 'used' })],
      ['a cancelled one', invite('bia@example.com', 1, { status: 'cancelled' })],
    ])('says nothing about %s', async (_, value) => {
      membersApi.listMemberInvites.mockResolvedValue([value])
      renderCenter()
      await waitFor(() => expect(membersApi.listMemberInvites).toHaveBeenCalled())
      await act(async () => {})
      expect(badge()).toBeNull()
    })

    it('snoozes for 7 days', async () => {
      membersApi.listMemberInvites.mockResolvedValue([invite('bia@example.com', 1)])
      const first = renderCenter()
      await counted('Pendências: 1 item')
      fireEvent.click(bell())
      fireEvent.click(entry('Convite pendente').getByRole('button', { name: 'Lembrar em 1 semana' }))
      await waitFor(() => expect(badge()).toBeNull())
      first.unmount()
      vi.setSystemTime(today(18))
      renderCenter()
      await counted('Pendências: 1 item')
    })

    it('never asks for a user without a household', async () => {
      renderCenter({ household: false })
      await act(async () => {})
      expect(membersApi.listMemberInvites).not.toHaveBeenCalled()
    })
  })

  it('every source declares how often it comes back, its key, snooze and actions', () => {
    for (const source of NOTICE_SOURCES) {
      expect(source.dedupeKey).toBeTruthy()
      expect(source.snoozeDays).toBeGreaterThan(0)
      expect(source.actions.length).toBeGreaterThan(0)
    }
    const interval = Object.fromEntries(NOTICE_SOURCES.map((source) => [source.id, source.intervalDays]))
    expect(interval).toMatchObject({ 'emergency-fund': 30, 'yield-reminder': 7, 'member-invite': 7 })
  })
})

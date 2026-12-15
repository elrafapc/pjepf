// The registry of "Pendências" (P-7, ADR-053). Each source in NOTICE_SOURCES declares how it behaves
// and has a hook that returns what is open now; a new one is another entry. Snoozing and
// "Não mostrar mais" are handled by the panel, the same way for every source.

import { useEffect, useState } from 'react'
import { onSuggestionSeen, syncEmergencyFund, type EmergencyFundState } from '../data/emergencyFund.ts'
import { countNewFeedback } from '../data/feedback.ts'
import { listMemberInvites } from '../data/members.ts'
import { listBoxesDueForYield } from '../data/yields.ts'
import { accessState, daysLabel } from '../domain/access.ts'
import {
  NOTICE_INTERVAL_DAYS,
  shouldNotifySuggestion,
  suggestionChange,
  type SuggestionChange,
} from '../domain/emergencyFund.ts'
import { INVITE_REMINDER_DAYS, inviteAgeDays, overdueInvites, type MemberInvite } from '../domain/members.ts'
import { currentMonth } from '../domain/month.ts'
import { SNOOZE_DAYS } from '../domain/notices.ts'
import { firstSteps, stepTarget, type StepId } from '../domain/setup.ts'
import { YIELD_INTERVAL_DAYS } from '../domain/yieldReminder.ts'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { useAccess } from './useAccess.ts'
import { useDismissals } from './dismissals.ts'
import { introVideoUrl } from './introVideo.ts'
import { useIsAdmin } from './useIsAdmin.ts'
import { useOnboarding } from './useOnboarding.ts'
import { useSetup } from './useSetup.ts'
import { useWeeklyBackup } from './useWeeklyBackup.ts'

export type NoticeAction = { label: string } & (
  | { /** A screen or sheet of the app. */ to: string }
  | { /** An outside page, opened in a new tab. */ href: string; onFollow: () => void }
  | { run: () => void }
)

export type Notice = {
  /** Stable: snoozes and "Não mostrar mais" are saved under it. */
  id: string
  title: string
  text: string
  action: NoticeAction
  /** Offers "Não mostrar mais". */
  dismissible?: boolean
  /** How many things are behind it: a snooze ends early when there are more of them. */
  count?: number
}

const VIDEO_WATCHED = 'video-watched'
/** The old "Primeiros passos" card's "Dispensar" (ADR-051): whoever used it sees no step here. */
const STEPS_DISMISSED = 'first-steps'

const STEPS: Record<StepId, { title: string; text: string; action: string }> = {
  plan: { title: 'Montar meu plano', text: 'Responda a poucas perguntas e o app monta o seu plano.', action: 'Ir para as boas-vindas' },
  balance: { title: 'Informar o saldo da conta corrente', text: 'Sem ele, o app não sabe quanto você tem.', action: 'Ir para Contas' },
  cards: { title: 'Cadastrar seus cartões', text: 'Com o dia de fechamento e o de vencimento.', action: 'Ir para Contas' },
  fixed: { title: 'Lançar as despesas fixas', text: 'Uma a uma: elas substituem a média do plano.', action: 'Ir para Saídas' },
  box: { title: 'Criar uma caixinha', text: 'Para separar o que você quer guardar.', action: 'Ir para Contas' },
  expense: { title: 'Lançar o primeiro gasto', text: 'Um gasto do dia a dia, à vista.', action: 'Fazer agora' },
  video: { title: 'Assistir ao vídeo de 2 minutos', text: 'Um passeio rápido pelo app. Abre em nova aba.', action: 'Fazer agora' },
}

const backup = {
  title: 'Fazer o backup da semana',
  text: 'Salve uma cópia dos seus dados. Leva poucos segundos.',
  action: 'Fazer agora',
}

/** The last week of the household's access (ADR-054). */
function useAccessNotices(): Notice[] {
  const access = useAccess()
  if (!access) return []
  const state = accessState(access.expiresAt, new Date())
  if (state.kind !== 'expiring') return []
  return [
    {
      id: 'access-renewal',
      title: `Seu acesso termina em ${daysLabel(state.daysLeft)}`,
      text: 'Depois disso você só consegue ver e baixar seus dados. Peça a renovação para continuar lançando.',
      action: { label: 'Solicitar renovação', to: '/renovacao' },
    },
  ]
}

/** For admins: messages nobody has looked at yet (ADR-055). A failed count lists nothing. */
function useFeedbackNotices(refreshKey: string): Notice[] {
  const admin = useIsAdmin()
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!admin) return
    let active = true
    countNewFeedback().then(
      (value) => active && setCount(value),
      () => active && setCount(0),
    )
    return () => {
      active = false
    }
  }, [admin, refreshKey])
  if (!admin || count === 0) return []
  return [
    {
      id: 'feedback',
      title: count === 1 ? '1 mensagem nova' : `${count} mensagens novas`,
      text: 'Sugestões e problemas enviados pelo app.',
      action: { label: 'Ver mensagens', to: '/admin#mensagens' },
      count,
    },
  ]
}

function useBackupNotices(): Notice[] {
  const { due, openPrompt } = useWeeklyBackup()
  if (!due) return []
  return [{ id: 'backup', title: backup.title, text: backup.text, action: { label: backup.action, run: openPrompt } }]
}

function useFirstStepNotices(refreshKey: string): Notice[] {
  const facts = useSetup(refreshKey)
  const dismissals = useDismissals()
  // Null without a household, which has no steps to take.
  const onboarding = useOnboarding()
  if (!facts || !dismissals || !onboarding || dismissals.has(STEPS_DISMISSED)) return []
  const videoUrl = introVideoUrl()
  const steps = firstSteps(facts, {
    planSkipped: onboarding.skipped,
    videoUrl,
    videoWatched: dismissals.has(VIDEO_WATCHED),
  })
  return steps
    .filter((step) => !step.done)
    .map(({ id }) => {
      const { title, text, action } = STEPS[id]
      return {
        id: `first-step:${id}`,
        title,
        text,
        action:
          id === 'video'
            ? { label: action, href: videoUrl, onFollow: () => dismissals.add(VIDEO_WATCHED) }
            : { label: action, to: stepTarget(id, currentMonth()) },
        dismissible: true,
      }
    })
}

const emergency = {
  action: 'Ver sugestão',
  title: (percent: number) => `A sugestão da reserva ${percent > 0 ? 'subiu' : 'caiu'} ${Math.abs(percent)}%`,
  amounts: (from: string, to: string) => `De ${from} para ${to}`,
  cost: (percent: number) => `porque seu custo mensal ${percent > 0 ? 'subiu' : 'caiu'} ${Math.abs(percent)}%`,
  coverage: (from: number, to: number) => `porque os meses para cobrir passaram de ${from} para ${to}`,
  followed: 'A meta da sua reserva foi atualizada automaticamente.',
  kept: 'A meta da sua reserva não mudou.',
  noBox: 'Você ainda não tem uma caixinha de reserva.',
}

function reasonText(change: SuggestionChange): string {
  return change.reason === 'cost' ? emergency.cost(change.percent) : emergency.coverage(change.from, change.to)
}

/**
 * The emergency fund suggestion moved (P-9). Computing it takes many reads, so only when the app
 * opens, the panel opens and after the sheet counted it as seen, not on every screen.
 */
function useEmergencyFundNotices({ opened }: NoticeContext): Notice[] {
  const money = useMoneyText()
  const householdId = useOnboarding()?.householdId
  const [state, setState] = useState<EmergencyFundState | null>(null)
  const [seen, setSeen] = useState(0)
  useEffect(() => onSuggestionSeen(() => setSeen((value) => value + 1)), [])
  useEffect(() => {
    if (!householdId) return
    let active = true
    syncEmergencyFund().then(
      (value) => active && setState(value),
      () => active && setState(null),
    )
    return () => {
      active = false
    }
  }, [householdId, opened, seen])
  if (!householdId || !state?.lastNotified) return []
  const { lastNotified, suggestionCents, months, box } = state
  if (!shouldNotifySuggestion(lastNotified, suggestionCents, new Date())) return []
  const change = suggestionChange(lastNotified, suggestionCents, months)
  const goal = !box ? emergency.noBox : box.followSuggestion && box.goalCents === suggestionCents ? emergency.followed : emergency.kept
  return [
    {
      id: 'emergency-fund',
      title: emergency.title(change.percent),
      text: `${emergency.amounts(money(lastNotified.suggestionCents), money(suggestionCents))}, ${reasonText(change)}. ${goal}`,
      action: { label: emergency.action, to: '/contas?abrir=fundo' },
    },
  ]
}

const yields = {
  title: 'Atualize o saldo das suas caixinhas',
  text: (names: string) => `Sem saldo conferido nos últimos 7 dias: ${names}.`,
  action: 'Atualizar saldo',
}

/** Savings boxes not checked in a week (P-9). The action opens the stalest one's "Atualizar saldo". */
function useYieldNotices({ refreshKey }: NoticeContext): Notice[] {
  const householdId = useOnboarding()?.householdId
  const [boxes, setBoxes] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    if (!householdId) return
    let active = true
    listBoxesDueForYield().then(
      (value) => active && setBoxes(value),
      () => active && setBoxes([]),
    )
    return () => {
      active = false
    }
  }, [householdId, refreshKey])
  const first = boxes[0]
  if (!householdId || !first) return []
  return [
    {
      id: 'yield-reminder',
      title: yields.title,
      text: yields.text(boxes.map((box) => box.name).join(', ')),
      action: { label: yields.action, to: `/contas?abrir=saldo-caixinha:${first.id}` },
    },
  ]
}

const invites = {
  title: (count: number) => (count === 1 ? 'Convite pendente' : `${count} convites pendentes`),
  one: (email: string, days: number) => `${email} ainda não usou o convite que você criou há ${days} dias.`,
  many: (emails: string) => `Ainda não usaram o convite que você criou: ${emails}.`,
  action: 'Ver convites',
}

/** The signed-in user's own invites nobody used in a week (ADR-057). */
function useInviteNotices({ refreshKey }: NoticeContext): Notice[] {
  const householdId = useOnboarding()?.householdId
  const [overdue, setOverdue] = useState<MemberInvite[]>([])
  useEffect(() => {
    if (!householdId) return
    let active = true
    listMemberInvites().then(
      (value) => active && setOverdue(overdueInvites(value, new Date())),
      () => active && setOverdue([]),
    )
    return () => {
      active = false
    }
  }, [householdId, refreshKey])
  const first = overdue[0]
  if (!householdId || !first) return []
  return [
    {
      id: 'member-invite',
      title: invites.title(overdue.length),
      text:
        overdue.length === 1
          ? invites.one(first.email, inviteAgeDays(first, new Date()))
          : invites.many(overdue.map((invite) => invite.email).join(', ')),
      action: { label: invites.action, to: '/mais/membros' },
      count: overdue.length,
    },
  ]
}

type NoticeContext = {
  /** Changes when data may have. */
  refreshKey: string
  /** How many times the panel was opened. */
  opened: number
}

export type NoticeSource = {
  id: string
  /** The soonest the same thing is raised again; null = listed for as long as it holds. */
  intervalDays: number | null
  /** One item per key, however many things are behind it. */
  dedupeKey: string
  snoozeDays: number
  /** Besides "Lembrar em 1 semana", which the panel adds to every item. */
  actions: readonly string[]
  useOpen: (context: NoticeContext) => Notice[]
}

/** In the order the panel lists them. */
export const NOTICE_SOURCES: readonly NoticeSource[] = [
  { id: 'access-renewal', intervalDays: null, dedupeKey: 'access-renewal', snoozeDays: SNOOZE_DAYS, actions: ['Solicitar renovação'], useOpen: useAccessNotices },
  { id: 'feedback', intervalDays: null, dedupeKey: 'feedback', snoozeDays: SNOOZE_DAYS, actions: ['Ver mensagens'], useOpen: ({ refreshKey }) => useFeedbackNotices(refreshKey) },
  { id: 'backup', intervalDays: 7, dedupeKey: 'backup', snoozeDays: SNOOZE_DAYS, actions: [backup.action], useOpen: useBackupNotices },
  { id: 'emergency-fund', intervalDays: NOTICE_INTERVAL_DAYS, dedupeKey: 'emergency-fund', snoozeDays: SNOOZE_DAYS, actions: [emergency.action], useOpen: useEmergencyFundNotices },
  { id: 'yield-reminder', intervalDays: YIELD_INTERVAL_DAYS, dedupeKey: 'yield-reminder', snoozeDays: SNOOZE_DAYS, actions: [yields.action], useOpen: useYieldNotices },
  { id: 'member-invite', intervalDays: INVITE_REMINDER_DAYS, dedupeKey: 'member-invite', snoozeDays: SNOOZE_DAYS, actions: [invites.action], useOpen: useInviteNotices },
  { id: 'first-steps', intervalDays: null, dedupeKey: 'first-step:<step>', snoozeDays: SNOOZE_DAYS, actions: [...new Set(Object.values(STEPS).map((step) => step.action))], useOpen: ({ refreshKey }) => useFirstStepNotices(refreshKey) },
]

export function useNotices(refreshKey: string, opened: number): Notice[] {
  // A constant list: the hooks run in the same order on every render.
  return NOTICE_SOURCES.flatMap((source) => source.useOpen({ refreshKey, opened }))
}

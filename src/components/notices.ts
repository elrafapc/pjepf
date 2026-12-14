// The registry of "Pendências" (P-7, ADR-053). Each source is a hook that returns what is open now;
// a new one (new version, …) is another hook added to useNotices. Snoozing and
// "Não mostrar mais" are handled by the panel, the same way for every source.

import { useEffect, useState } from 'react'
import { countNewFeedback } from '../data/feedback.ts'
import { accessState, daysLabel } from '../domain/access.ts'
import { currentMonth } from '../domain/month.ts'
import { firstSteps, stepTarget, type StepId } from '../domain/setup.ts'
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

/** Every source, in the order the panel lists them. `refreshKey` changes when data may have. */
export function useNotices(refreshKey: string): Notice[] {
  const accessNotices = useAccessNotices()
  const feedbackNotices = useFeedbackNotices(refreshKey)
  const backupNotices = useBackupNotices()
  const stepNotices = useFirstStepNotices(refreshKey)
  return [...accessNotices, ...feedbackNotices, ...backupNotices, ...stepNotices]
}

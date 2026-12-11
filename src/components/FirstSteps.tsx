// Início → "Primeiros passos" (T16g, ADR-051): what is still missing to use the app well, each step
// a link to the exact screen or sheet. Steps complete themselves from the data; the card goes away
// when all are done, or when the user dismisses it.

import { Link, useLocation } from 'react-router-dom'
import { originFor } from '../domain/breadcrumbs.ts'
import { currentMonth } from '../domain/month.ts'
import { firstSteps, stepTarget, type SetupFacts, type StepId } from '../domain/setup.ts'
import { Button } from '../ui/Button.tsx'
import { ProgressBar } from '../ui/ProgressBar.tsx'
import { ChevronRightIcon } from '../ui/icons.tsx'
import { useDismissals } from './dismissals.ts'
import { introVideoUrl } from './introVideo.ts'
import { useOnboarding } from './useOnboarding.ts'

const DISMISSED = 'first-steps'
const VIDEO_WATCHED = 'video-watched'

const text = {
  title: 'Primeiros passos',
  progress: (done: number, total: number) => `${done} de ${total}`,
  dismiss: 'Dispensar',
  done: 'Feito:',
  newTab: '(abre em nova aba)',
  steps: {
    plan: 'Montar meu plano',
    balance: 'Informar o saldo atual da conta corrente',
    cards: 'Cadastrar seus cartões, com fechamento e vencimento',
    fixed: 'Lançar as despesas fixas, uma a uma (substituem a média)',
    box: 'Criar uma caixinha',
    expense: 'Lançar o primeiro gasto do dia a dia',
    video: 'Assistir ao vídeo de 2 minutos',
  } satisfies Record<StepId, string>,
}

export function FirstSteps({ facts }: { facts: SetupFacts | null }) {
  const dismissals = useDismissals()
  const onboarding = useOnboarding()
  const { pathname, search } = useLocation()
  if (!facts || !dismissals || dismissals.has(DISMISSED)) return null

  const videoUrl = introVideoUrl()
  const steps = firstSteps(facts, {
    planSkipped: onboarding?.skipped === true,
    videoUrl,
    videoWatched: dismissals.has(VIDEO_WATCHED),
  })
  const done = steps.filter((step) => step.done).length
  if (done === steps.length) return null
  const state = { origin: originFor(pathname, search) }

  return (
    <section className="first-steps" aria-labelledby="first-steps-title">
      <div className="first-steps__head">
        <h2 id="first-steps-title" className="t-heading">
          {text.title}
        </h2>
        <span className="t-label num">{text.progress(done, steps.length)}</span>
        <Button variant="ghost" className="first-steps__dismiss" onClick={() => dismissals.add(DISMISSED)}>
          {text.dismiss}
        </Button>
      </div>
      <ProgressBar value={done} max={steps.length} goal />
      <ol className="first-steps__list">
        {steps.map(({ id, done: stepDone }) => {
          const label = text.steps[id]
          let content
          if (stepDone) {
            content = (
              <span className="first-steps__item first-steps__item--done">
                <span aria-hidden="true">✓</span>
                <span className="visually-hidden">{text.done}</span>
                <span>{label}</span>
              </span>
            )
          } else if (id === 'video') {
            content = (
              <a
                href={videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="first-steps__item"
                onClick={() => dismissals.add(VIDEO_WATCHED)}
              >
                <span aria-hidden="true">○</span>
                <span>
                  {label} <span className="visually-hidden">{text.newTab}</span>
                </span>
                <ChevronRightIcon size={20} />
              </a>
            )
          } else {
            content = (
              <Link to={stepTarget(id, currentMonth())} state={state} className="first-steps__item">
                <span aria-hidden="true">○</span>
                <span>{label}</span>
                <ChevronRightIcon size={20} />
              </Link>
            )
          }
          return <li key={id}>{content}</li>
        })}
      </ol>
    </section>
  )
}

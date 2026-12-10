// The weekly pace under "Dia a dia" on Início (T16a, ADR-047): this week in the current month, the
// list of weeks in any other.

import { useState } from 'react'
import { weekOf, type Week } from '../domain/weekly.ts'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { shortDate } from '../ui/format.ts'
import { useMoneyText } from '../ui/useMoneyText.ts'

const text = {
  thisWeek: (range: string) => `Esta semana (${range})`,
  spentOf: (spent: string, limit: string) => `${spent} de ${limit}`,
  onPace: '✓ Dentro do ritmo',
  over: (amount: string) => `▲ Acima do ritmo em ${amount}`,
  seeWeeks: 'Ver semanas',
  weeks: 'Semanas do mês',
  note: 'Conta só débito e Pix. Compras no cartão não entram.',
  close: 'Fechar',
}

/** "07–13/12" (a week never leaves its month). */
const range = (week: Week) => `${week.start.slice(8, 10)}–${shortDate(week.end)}`

function WeekStatus({ week }: { week: Week }) {
  const money = useMoneyText()
  return week.overCents > 0 ? (
    <span className="tone-alert">{text.over(money(week.overCents))}</span>
  ) : (
    <span className="tone-neutral">{text.onPace}</span>
  )
}

function WeekList({ weeks }: { weeks: Week[] }) {
  const money = useMoneyText()
  return (
    <ul className="week-list" aria-label={text.weeks}>
      {weeks.map((week) => (
        <li key={week.start}>
          <div className="week-list__line">
            <span className="t-label">{range(week)}</span>
            <span className="t-body num">{text.spentOf(money(week.spentCents), money(week.limitCents))}</span>
          </div>
          <p className="t-caption">
            <WeekStatus week={week} />
          </p>
        </li>
      ))}
    </ul>
  )
}

export function WeekPace({ weeks, today }: { weeks: Week[]; today: string }) {
  const money = useMoneyText()
  const [open, setOpen] = useState(false)
  const week = weekOf(weeks, today)

  // A past or future month has no "this week".
  if (!week) return <WeekList weeks={weeks} />

  const used = week.limitCents > 0 ? week.spentCents / week.limitCents : week.spentCents > 0 ? 1 : 0

  return (
    <div className="week-pace">
      <div className="dash-envelope__head">
        <span>{text.thisWeek(range(week))}:</span>
        <span className="num">{text.spentOf(money(week.spentCents), money(week.limitCents))}</span>
      </div>
      <svg
        className="dash-envelope__track week-pace__track"
        data-tone={week.overCents > 0 ? 'over' : 'ok'}
        aria-hidden="true"
      >
        <rect width={`${Math.min(Math.max(used, 0), 1) * 100}%`} height="100%" />
      </svg>
      <p className="t-caption">
        <WeekStatus week={week} />
      </p>
      <button type="button" className="dash-link week-pace__more" onClick={() => setOpen(true)}>
        {text.seeWeeks}
      </button>
      <BottomSheet
        open={open}
        title={text.weeks}
        onClose={() => setOpen(false)}
        action={
          <Button variant="ghost" onClick={() => setOpen(false)}>
            {text.close}
          </Button>
        }
      >
        <p className="t-caption tone-neutral">{text.note}</p>
        <WeekList weeks={weeks} />
      </BottomSheet>
    </div>
  )
}

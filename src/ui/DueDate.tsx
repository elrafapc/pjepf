import { monthLabel, monthOf } from '../domain/month.ts'

/** "05 DEZ" chip of a due date; "—" when there is none. */
export function DueDate({ date, late = false }: { date: string | null; late?: boolean }) {
  return (
    <span className={late ? 'due-date due-date--late' : 'due-date'} aria-hidden={date === null}>
      {date === null ? (
        '—'
      ) : (
        <>
          <span className="due-date__day">{date.slice(8, 10)}</span>
          <span className="due-date__month">{monthLabel(monthOf(date)).split('/')[0]!.toUpperCase()}</span>
        </>
      )}
    </span>
  )
}

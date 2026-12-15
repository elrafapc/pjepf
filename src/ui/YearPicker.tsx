import { ChevronLeftIcon, ChevronRightIcon } from './icons.tsx'

const text = {
  previous: 'Ano anterior',
  next: 'Próximo ano',
}

type YearPickerProps = {
  year: number
  /** First and last year that can be chosen; the arrows stop there. */
  first: number
  last: number
  onChange: (year: number) => void
}

/** ‹ 2026 › — one arrow per direction; a year outside the range is disabled, not hidden. */
export function YearPicker({ year, first, last, onChange }: YearPickerProps) {
  return (
    <div className="year-picker" role="group" aria-label={`Ano ${year}`}>
      <button type="button" className="icon-btn" aria-label={text.previous} disabled={year <= first} onClick={() => onChange(year - 1)}>
        <ChevronLeftIcon />
      </button>
      <span className="year-picker__label num" aria-live="polite">
        {year}
      </span>
      <button type="button" className="icon-btn" aria-label={text.next} disabled={year >= last} onClick={() => onChange(year + 1)}>
        <ChevronRightIcon />
      </button>
    </div>
  )
}

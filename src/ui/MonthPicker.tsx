import { useState } from 'react'
import { addMonths, currentMonth, monthLabel, type Month } from '../domain/month.ts'
import { BottomSheet } from './BottomSheet.tsx'
import { Button } from './Button.tsx'
import { Chip } from './Chip.tsx'
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from './icons.tsx'

const text = {
  previous: 'Mês anterior',
  next: 'Próximo mês',
  choose: (label: string) => `Escolher mês, atual ${label}`,
  sheetTitle: 'Escolher mês',
  previousYear: 'Ano anterior',
  nextYear: 'Próximo ano',
  current: 'Ir para o mês atual',
}

const MONTH_INDEXES = Array.from({ length: 12 }, (_, i) => i)

function monthAt(year: number, index: number): Month {
  return `${String(year).padStart(4, '0')}-${String(index + 1).padStart(2, '0')}-01`
}

type MonthPickerProps = {
  month: Month
  onChange: (month: Month) => void
}

/** ‹ dez/2026 ▾ › — arrows move ±1 month across years; the label opens a year/month sheet. */
export function MonthPicker({ month, onChange }: MonthPickerProps) {
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(() => Number(month.slice(0, 4)))
  const label = monthLabel(month)

  function openSheet() {
    setYear(Number(month.slice(0, 4)))
    setOpen(true)
  }

  function pick(value: Month) {
    setOpen(false)
    if (value !== month) onChange(value)
  }

  return (
    <div className="month-picker">
      <button type="button" className="icon-btn" aria-label={text.previous} onClick={() => onChange(addMonths(month, -1))}>
        <ChevronLeftIcon />
      </button>
      <button type="button" className="month-picker__label" aria-label={text.choose(label)} onClick={openSheet}>
        {label}
        <ChevronDownIcon size={20} />
      </button>
      <button type="button" className="icon-btn" aria-label={text.next} onClick={() => onChange(addMonths(month, 1))}>
        <ChevronRightIcon />
      </button>

      <BottomSheet open={open} title={text.sheetTitle} onClose={() => setOpen(false)}>
        <div className="month-sheet__year">
          <button type="button" className="icon-btn" aria-label={text.previousYear} onClick={() => setYear(year - 1)}>
            <ChevronLeftIcon />
          </button>
          <span aria-live="polite">{year}</span>
          <button type="button" className="icon-btn" aria-label={text.nextYear} onClick={() => setYear(year + 1)}>
            <ChevronRightIcon />
          </button>
        </div>
        <div className="month-sheet__grid">
          {MONTH_INDEXES.map((index) => {
            const value = monthAt(year, index)
            const [short] = monthLabel(value).split('/')
            return (
              <Chip key={value} selected={value === month} onClick={() => pick(value)} aria-label={monthLabel(value)}>
                {short}
              </Chip>
            )
          })}
        </div>
        <Button variant="secondary" block onClick={() => pick(currentMonth())}>
          {text.current}
        </Button>
      </BottomSheet>
    </div>
  )
}

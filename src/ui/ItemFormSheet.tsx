import { useId, useState, type FormEvent } from 'react'
import { addMonths, compareMonths, monthLabel, type Month } from '../domain/month.ts'
import type { ItemKind } from '../domain/recurrence.ts'
import { AmountInput } from './AmountInput.tsx'
import { BottomSheet } from './BottomSheet.tsx'
import { Button } from './Button.tsx'
import { Field } from './Field.tsx'

export type ItemFormValues = {
  name: string
  /** Cents. */
  amount: number
  recurring: boolean
  /** Start month, or the month of a one-off. */
  startMonth: Month
  /** Last month (inclusive); null = no end. Always null for a one-off. */
  endMonth: Month | null
  /** Only ever true for a recurring business cost. */
  isOwnerSalary: boolean
}

type ItemFormSheetProps = {
  open: boolean
  kind: ItemKind
  /** Sheet title, e.g. "Nova receita do CNPJ". */
  title: string
  /** Month the form starts on. */
  month: Month
  busy?: boolean
  /** Error from saving, shown above the button. */
  error?: string | null
  onSave: (values: ItemFormValues) => void
  onClose: () => void
}

const text = {
  name: 'Nome',
  amount: 'Valor',
  frequency: 'Frequência',
  recurring: 'Todo mês',
  oneOff: 'Só uma vez',
  startMonth: 'Mês inicial',
  oneOffMonth: 'Mês',
  noEnd: 'Sem data de fim',
  endMonth: 'Mês final',
  endHelp: 'Último mês em que o item aparece.',
  ownerSalary: 'É o pró-labore',
  save: 'Salvar',
  cancel: 'Cancelar',
  errors: {
    name: 'Informe o nome.',
    endBeforeStart: 'O mês final não pode ser antes do mês inicial.',
  },
}

// Months offered in the selects: a window around the month the form opened on.
const MONTHS_BEFORE = 24
const MONTHS_AFTER = 60
const END_MONTHS = 120

function monthRange(from: Month, count: number): Month[] {
  return Array.from({ length: count }, (_, i) => addMonths(from, i))
}

type MonthSelectProps = { label: string; value: Month; options: Month[]; onChange: (month: Month) => void; error?: string; help?: string }

/** Month choice in pt-BR ("mar/2026"); never the browser's date picker. */
function MonthSelect({ label, value, options, onChange, error, help }: MonthSelectProps) {
  const all = options.includes(value) ? options : [value, ...options]
  return (
    <Field label={label} error={error} help={help}>
      {(control) => (
        <select {...control} className="input" value={value} onChange={(event) => onChange(event.target.value)}>
          {all.map((month) => (
            <option key={month} value={month}>
              {monthLabel(month)}
            </option>
          ))}
        </select>
      )}
    </Field>
  )
}

function ItemForm({ kind, title, month, busy = false, error, onSave, onClose }: Omit<ItemFormSheetProps, 'open'>) {
  const [name, setName] = useState('')
  const [amount, setAmount] = useState(0)
  const [recurring, setRecurring] = useState(true)
  const [startMonth, setStartMonth] = useState(month)
  const [noEnd, setNoEnd] = useState(true)
  const [endMonth, setEndMonth] = useState(month)
  const [isOwnerSalary, setIsOwnerSalary] = useState(false)
  const [nameError, setNameError] = useState<string | undefined>()
  const [endError, setEndError] = useState<string | undefined>()
  const frequencyId = useId()

  const hasEnd = recurring && !noEnd
  const showOwnerSalary = recurring && kind === 'business_cost'

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const missingName = name.trim() ? undefined : text.errors.name
    const badEnd = hasEnd && compareMonths(endMonth, startMonth) < 0 ? text.errors.endBeforeStart : undefined
    setNameError(missingName)
    setEndError(badEnd)
    if (missingName || badEnd) return
    onSave({
      name: name.trim(),
      amount,
      recurring,
      startMonth,
      endMonth: hasEnd ? endMonth : null,
      isOwnerSalary: showOwnerSalary && isOwnerSalary,
    })
  }

  return (
    <BottomSheet
      open
      title={title}
      onClose={onClose}
      action={
        <Button variant="ghost" onClick={onClose}>
          {text.cancel}
        </Button>
      }
    >
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <Field label={text.name} error={nameError}>
          {(control) => (
            <input
              {...control}
              className="input"
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <AmountInput label={text.amount} value={amount} onChange={setAmount} />

        <div className="field">
          <span id={frequencyId} className="field__label">
            {text.frequency}
          </span>
          <div role="radiogroup" aria-labelledby={frequencyId} className="segmented">
            {[
              { value: true, label: text.recurring },
              { value: false, label: text.oneOff },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                role="radio"
                aria-checked={recurring === option.value}
                className="segmented__option"
                onClick={() => setRecurring(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <MonthSelect
          label={recurring ? text.startMonth : text.oneOffMonth}
          value={startMonth}
          options={monthRange(addMonths(month, -MONTHS_BEFORE), MONTHS_BEFORE + MONTHS_AFTER + 1)}
          onChange={setStartMonth}
        />

        {recurring && (
          <label className="check">
            <input type="checkbox" checked={noEnd} onChange={(event) => setNoEnd(event.target.checked)} />
            {text.noEnd}
          </label>
        )}
        {hasEnd && (
          <MonthSelect
            label={text.endMonth}
            value={endMonth}
            options={monthRange(startMonth, END_MONTHS + 1)}
            onChange={setEndMonth}
            error={endError}
            help={text.endHelp}
          />
        )}

        {showOwnerSalary && (
          <label className="check">
            <input type="checkbox" checked={isOwnerSalary} onChange={(event) => setIsOwnerSalary(event.target.checked)} />
            {text.ownerSalary}
          </label>
        )}

        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
      </form>
    </BottomSheet>
  )
}

/**
 * New item form in a sheet: Nome, Valor, Frequência, Mês inicial, "Sem data de fim" (on by
 * default → end month null) revealing Mês final, and "É o pró-labore" for business costs only.
 */
export function ItemFormSheet({ open, ...props }: ItemFormSheetProps) {
  if (!open) return null
  return <ItemForm {...props} />
}

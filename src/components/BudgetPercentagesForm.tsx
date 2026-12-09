// The six budget percentages (ADR-010): "Ajustar % deste mês" in Mês → Plano and "Planejamento
// padrão" in Mais. Saving needs every field valid and a total of exactly 100%.

import { useState, type FormEvent, type ReactNode } from 'react'
import {
  BUDGET_GROUPS,
  parseBudgetPercent,
  percentagesTotal,
  type BudgetGroup,
  type Percentages,
} from '../domain/budget.ts'
import { FULL_PERCENT, formatPercent, percentNumber } from '../domain/percent.ts'
import { Button } from '../ui/Button.tsx'
import { Field } from '../ui/Field.tsx'
import { GROUP_LABELS } from './budgetLabels.ts'

const text = {
  field: (label: string) => `${label} (%)`,
  invalid: 'Use um número de 0 a 100.',
  total: (value: string) => `Total: ${value}`,
  totalOff: (value: string, missing: string) => `Total: ${value} · a soma precisa dar 100% (${missing})`,
  missing: (value: string) => `faltam ${value}`,
  extra: (value: string) => `sobram ${value}`,
  contributionsHelp: 'Sem contribuições no mês, este % fica como não destinado.',
  save: 'Salvar',
}

type BudgetPercentagesFormProps = {
  /** Accessible name of the form. */
  label: string
  initial: Percentages
  busy: boolean
  error?: string | null
  onSave: (percentages: Percentages) => void
  /** Extra controls under "Salvar" (e.g. "Usar o padrão"). */
  children?: ReactNode
}

export function BudgetPercentagesForm({ label, initial, busy, error, onSave, children }: BudgetPercentagesFormProps) {
  const [values, setValues] = useState<Record<BudgetGroup, string>>(
    () => Object.fromEntries(BUDGET_GROUPS.map((group) => [group, percentNumber(initial[group])])) as Record<BudgetGroup, string>,
  )

  const parsed = BUDGET_GROUPS.map((group) => [group, parseBudgetPercent(values[group])] as const)
  const complete = parsed.every(([, value]) => value !== null)
  const percentages = Object.fromEntries(parsed.map(([group, value]) => [group, value ?? 0])) as Percentages
  const total = percentagesTotal(percentages)
  const valid = complete && total === FULL_PERCENT

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (valid && !busy) onSave(percentages)
  }

  const difference = FULL_PERCENT - total
  const totalText =
    total === FULL_PERCENT
      ? text.total(formatPercent(total))
      : text.totalOff(
          formatPercent(total),
          difference > 0 ? text.missing(formatPercent(difference)) : text.extra(formatPercent(-difference)),
        )

  return (
    <form className="item-form" aria-label={label} noValidate onSubmit={handleSubmit}>
      <div className="percent-grid">
        {BUDGET_GROUPS.map((group) => {
          const invalid = parseBudgetPercent(values[group]) === null
          return (
            <Field
              key={group}
              label={text.field(GROUP_LABELS[group])}
              error={invalid ? text.invalid : undefined}
              help={group === 'contributions' ? text.contributionsHelp : undefined}
            >
              {(control) => (
                <input
                  {...control}
                  className="input num"
                  inputMode="decimal"
                  autoComplete="off"
                  value={values[group]}
                  onChange={(event) => setValues((current) => ({ ...current, [group]: event.target.value }))}
                />
              )}
            </Field>
          )
        })}
      </div>
      <p className={`t-label ${total === FULL_PERCENT ? 'tone-neutral' : 'tone-alert'}`} aria-live="polite">
        {total === FULL_PERCENT ? '' : '▲ '}
        {totalText}
      </p>
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" block disabled={busy || !valid}>
        {text.save}
      </Button>
      {children}
    </form>
  )
}

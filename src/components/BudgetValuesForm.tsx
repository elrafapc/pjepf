// "Ajustar este mês" (SCREENS.md, ADR-030): every budget group in % or R$ (typing one updates
// the other), with live allocated, planned and leftover, what planned asks for, the total,
// "Mandar para a Poupança" and "Cobrir faltas (sai da Poupança)". Saving needs exactly 100,0%.

import { useState, type FormEvent, type ReactNode } from 'react'
import {
  buildBudget,
  coverGaps,
  formatShare,
  hasGaps,
  parseTenthPercent,
  plannedGap,
  sendToSavings,
  shareOf,
  tenthNumber,
  type BudgetInput,
  type BudgetRow,
  type BudgetValue,
  type MonthValue,
} from '../domain/budget.ts'
import { Button } from '../ui/Button.tsx'
import { centsFromInput, formatAmount } from '../ui/format.ts'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { formatValue } from './budgetFormat.ts'

const text = {
  percentLabel: (name: string) => `${name} em %`,
  amountLabel: (name: string) => `${name} em R$`,
  invalid: 'Use um número de 0 a 100, com até uma casa decimal.',
  figures: (allocated: string, planned: string, leftover: string) =>
    `Destinado ${allocated} · Previsto ${planned} · Sobra ${leftover}`,
  asks: (share: string) => `Previsto pede ${share}`,
  short: (points: string) => `faltam ${points} pontos`,
  spare: (points: string) => `sobram ${points} pontos`,
  total: (share: string) => `Total ${share}`,
  totalOff: 'A soma precisa dar exatamente 100,0% da renda pessoal.',
  unallocated: (amount: string) => `Sem destino: ${amount}`,
  overBase: (amount: string) => `▲ ${amount} além da renda pessoal`,
  sendToSavings: 'Mandar para a Poupança',
  coverGaps: 'Cobrir faltas (sai da Poupança)',
  savingsBelow: (name: string, target: string) => `● ${name} abaixo da meta (padrão ${target})`,
  noBase: 'Sem renda pessoal planejada neste mês: informe as receitas antes de ajustar.',
  save: 'Salvar',
}

function withoutKey(record: Record<string, string>, key: string): Record<string, string> {
  const next = { ...record }
  delete next[key]
  return next
}

type BudgetValuesFormProps = {
  /** Accessible name of the form. */
  label: string
  /** Everything buildBudget needs except the values being edited. */
  input: Omit<BudgetInput, 'monthValues'>
  /** Values the form starts from (the month's, own or default). */
  initial: readonly MonthValue[]
  busy: boolean
  error?: string | null
  onSave: (values: MonthValue[]) => void
  /** Extra controls under "Salvar" (e.g. "Usar o planejamento padrão"). */
  children?: ReactNode
}

export function BudgetValuesForm({ label, input, initial, busy, error, onSave, children }: BudgetValuesFormProps) {
  const money = useMoneyText()
  const [values, setValues] = useState<MonthValue[]>(() => [...initial])
  // What is being typed in a % field, so "30," survives until it parses.
  const [drafts, setDrafts] = useState<Record<string, string>>({})

  const budget = buildBudget({ ...input, monthValues: values })
  const base = budget.baseCents

  function setValue(groupId: string, value: BudgetValue) {
    setValues((current) =>
      current.some((entry) => entry.groupId === groupId)
        ? current.map((entry) => (entry.groupId === groupId ? { groupId, value } : entry))
        : [...current, { groupId, value }],
    )
  }

  function replaceAll(next: MonthValue[]) {
    setDrafts({})
    setValues(next)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (budget.complete && !busy) onSave(budget.rows.map((row) => ({ groupId: row.group.id, value: row.value })))
  }

  const savings = budget.rows.find((row) => row.group.kind === 'savings')

  return (
    <form className="item-form" aria-label={label} noValidate onSubmit={handleSubmit}>
      {base <= 0 && <p className="t-body tone-neutral">{text.noBase}</p>}
      <ul className="item-list budget-list">
        {budget.rows.map((row) => (
          <GroupEditor
            key={row.group.id}
            row={row}
            baseCents={base}
            draft={drafts[row.group.id]}
            onPercent={(raw) => {
              setDrafts((current) => ({ ...current, [row.group.id]: raw }))
              const basisPoints = parseTenthPercent(raw)
              if (basisPoints !== null) setValue(row.group.id, { type: 'percent', value: basisPoints })
            }}
            onPercentBlur={() => {
              if (parseTenthPercent(drafts[row.group.id] ?? '') === null) return
              setDrafts((current) => withoutKey(current, row.group.id))
            }}
            onAmount={(cents) => {
              setDrafts((current) => withoutKey(current, row.group.id))
              setValue(row.group.id, { type: 'amount', value: cents })
            }}
          />
        ))}
      </ul>

      <p className={`t-heading num ${budget.complete ? '' : 'tone-alert'}`} aria-live="polite">
        {budget.complete ? '' : '▲ '}
        {text.total(formatShare(budget.totalShare))}
      </p>
      {!budget.complete && <p className="t-caption tone-neutral">{text.totalOff}</p>}

      {budget.unallocatedCents > 0 && (
        <div className="budget-unallocated">
          <p className="t-label">{text.unallocated(money(budget.unallocatedCents))}</p>
          {savings && (
            <Button variant="ghost" disabled={busy} onClick={() => replaceAll(sendToSavings(budget))}>
              {text.sendToSavings}
            </Button>
          )}
        </div>
      )}
      {budget.unallocatedCents < 0 && (
        <p className="t-label tone-alert">{text.overBase(money(-budget.unallocatedCents))}</p>
      )}
      {savings && hasGaps(budget) && (
        <Button variant="ghost" disabled={busy} onClick={() => replaceAll(coverGaps(budget))}>
          {text.coverGaps}
        </Button>
      )}
      {savings?.belowTarget && (
        <p className="t-label tone-estimated" role="status">
          {text.savingsBelow(savings.group.name, formatValue(savings.group.defaultValue, money))}
        </p>
      )}

      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" block disabled={busy || !budget.complete}>
        {text.save}
      </Button>
      {children}
    </form>
  )
}

type GroupEditorProps = {
  row: BudgetRow
  baseCents: number
  draft: string | undefined
  onPercent: (raw: string) => void
  onPercentBlur: () => void
  onAmount: (cents: number) => void
}

function GroupEditor({ row, baseCents, draft, onPercent, onPercentBlur, onAmount }: GroupEditorProps) {
  const money = useMoneyText()
  const name = row.group.name
  const percentText = draft ?? tenthNumber(row.value.type === 'percent' ? row.value.value : shareOf(row.allocatedCents, baseCents))
  const invalid = draft !== undefined && parseTenthPercent(draft) === null
  const gap = plannedGap(row, baseCents)
  // Dia a dia and Poupança plan exactly what they get, so there is nothing to ask for.
  const showGap = row.group.kind === 'cards' || row.group.kind === 'items'
  return (
    <li className="budget-row" aria-label={name}>
      <span className="budget-row__name">{name}</span>
      <div className="budget-edit__inputs">
        <label className="budget-edit__input">
          <span className="t-caption tone-neutral">%</span>
          <input
            className="input num"
            inputMode="decimal"
            autoComplete="off"
            aria-label={text.percentLabel(name)}
            aria-invalid={invalid || undefined}
            value={percentText}
            onChange={(event) => onPercent(event.target.value)}
            onBlur={onPercentBlur}
          />
        </label>
        <label className="budget-edit__input">
          <span className="t-caption tone-neutral">R$</span>
          <input
            className="input num"
            inputMode="numeric"
            autoComplete="off"
            aria-label={text.amountLabel(name)}
            value={formatAmount(row.allocatedCents)}
            onChange={(event) => onAmount(centsFromInput(event.target.value))}
          />
        </label>
      </div>
      {invalid && (
        <p className="field__error" role="alert">
          {text.invalid}
        </p>
      )}
      <p className={`t-caption num ${row.over ? 'tone-alert' : 'tone-neutral'}`}>
        {text.figures(money(row.allocatedCents), money(row.plannedCents), money(row.leftoverCents))}
      </p>
      {showGap && (
        <p className={`t-caption num ${gap.short ? 'tone-alert' : 'tone-neutral'}`}>
          {gap.short ? '▲ ' : ''}
          {text.asks(formatShare(gap.plannedShare))} ·{' '}
          {gap.short ? text.short(tenthNumber(gap.points)) : text.spare(tenthNumber(gap.points))}
        </p>
      )}
    </li>
  )
}

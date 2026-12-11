// "Ajustar este mês" (SCREENS.md, ADR-030): every budget group in % or R$ (typing one updates
// the other), with live allocated, planned and leftover, what planned asks for, the total,
// "Completar" and "Cobrir faltas (sai da Poupança)". Saving needs the groups to add up to the
// personal income to the cent; % is derived for display only (ADR-043).

import { useState, type FormEvent, type ReactNode } from 'react'
import {
  buildBudget,
  completeGroup,
  coverGaps,
  formatShare,
  hasGaps,
  parseTenthPercent,
  plannedGap,
  shareNumber,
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
  totalComplete: (share: string, amount: string) => `Total ${share} · ${amount} sem destino`,
  totalUnder: (amount: string) => `▲ Sobram ${amount} sem destino`,
  totalOver: (amount: string) => `▲ Faltam ${amount}: o destinado passa da renda pessoal`,
  totalOff: 'A soma dos grupos em R$ precisa fechar na renda pessoal, ao centavo.',
  complete: 'Completar',
  completeLabel: (name: string) => `Completar ${name}`,
  completeWith: (name: string) => `Completar com ${name}`,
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
            onComplete={
              row === savings && !budget.complete && base > 0
                ? () => replaceAll(completeGroup(budget, row.group.id))
                : undefined
            }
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

      {/* Without income there is nothing to close on: the 100% total shows once there is a base. */}
      {base <= 0 ? null : budget.complete ? (
        <p className="t-heading num" aria-live="polite">
          {text.totalComplete(formatShare(budget.totalShare), money(0))}
        </p>
      ) : (
        <div className="budget-unallocated" aria-live="polite">
          <p className="t-heading num tone-alert">
            {budget.unallocatedCents > 0
              ? text.totalUnder(money(budget.unallocatedCents))
              : text.totalOver(money(-budget.unallocatedCents))}
          </p>
          {savings && base > 0 && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => replaceAll(completeGroup(budget, savings.group.id))}
            >
              {text.completeWith(savings.group.name)}
            </Button>
          )}
        </div>
      )}
      {base > 0 && !budget.complete && <p className="t-caption tone-neutral">{text.totalOff}</p>}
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
  /** "Completar" next to the group (Poupança while the month does not close). */
  onComplete?: () => void
  onPercent: (raw: string) => void
  onPercentBlur: () => void
  onAmount: (cents: number) => void
}

function GroupEditor({ row, baseCents, draft, onComplete, onPercent, onPercentBlur, onAmount }: GroupEditorProps) {
  const money = useMoneyText()
  const name = row.group.name
  // A typed percent keeps one decimal; an R$ group shows its share with two (21,02).
  const percentText = draft ?? shareNumber(row.value, row.share)
  const invalid = draft !== undefined && parseTenthPercent(draft) === null
  const gap = plannedGap(row, baseCents)
  // Dia a dia and Poupança plan exactly what they get, so there is nothing to ask for.
  const showGap = row.group.kind === 'cards' || row.group.kind === 'items'
  return (
    <li className="budget-row" aria-label={name}>
      <div className="budget-row__head">
        <span className="budget-row__name">{name}</span>
        {onComplete && (
          <Button variant="ghost" aria-label={text.completeLabel(name)} onClick={onComplete}>
            {text.complete}
          </Button>
        )}
      </div>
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

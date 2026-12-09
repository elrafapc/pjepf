// Mês → Plano (SCREENS.md §2, T14, T14b): the month-end projection (ADR-025), then the
// household's budget groups (destinado · previsto · pago · sobra) with overspend alerts, the
// "Sem destino" line, the economic balance and "Ajustar este mês" (ADR-030). Everything is
// computed on render from the month's items and what getBudgetMonth reads; a change anywhere in
// the month (items reloaded) or a "+ Gasto" (the screen remounts) reads it again.

import { useEffect, useRef, useState } from 'react'
import { getBudgetMonth, resetMonthValues, saveMonthValues, type BudgetMonth } from '../data/budget.ts'
import {
  buildBudget,
  formatShare,
  monthValuesOf,
  sendToSavings,
  type BudgetRow,
  type MonthValue,
} from '../domain/budget.ts'
import type { Month } from '../domain/month.ts'
import { projectMonthEnd } from '../domain/projection.ts'
import type { MonthItem } from '../domain/recurrence.ts'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { Money } from '../ui/Money.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { InfoTip } from '../ui/InfoTip.tsx'
import { formatValue } from './budgetFormat.ts'
import { BudgetValuesForm } from './BudgetValuesForm.tsx'
import MonthClose from './MonthClose.tsx'
import { ProjectionCard } from './ProjectionCard.tsx'

const text = {
  section: 'Plano',
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar o plano.',
  retry: 'Tentar de novo',
  budget: 'Planejamento',
  base: (amount: string) => `Base ${amount}`,
  baseHelp: 'Renda pessoal planejada do mês (pró-labore + saldo final).',
  ownValues: 'Este mês usa valores próprios.',
  defaultValues: 'Este mês usa o planejamento padrão.',
  allocated: 'Destinado',
  allocatedHelp: 'Parte da renda pessoal reservada para o grupo, em % ou em R$.',
  planned: 'Previsto',
  plannedHelp: 'O que você tem a pagar no mês.',
  paid: 'Pago',
  leftover: 'Sobra',
  leftoverHelp: 'Destinado − previsto.',
  groupTitle: (name: string, share: string) => `${name} · ${share}`,
  defaultNote: (value: string) => ` (padrão ${value})`,
  over: (amount: string) => `▲ ${amount} acima do destinado`,
  belowTarget: '● Abaixo da meta',
  unallocated: (amount: string) => `Sem destino: ${amount}`,
  overBase: (amount: string) => `▲ Destinado passa da renda pessoal em ${amount}`,
  sendToSavings: 'Mandar para a Poupança',
  adjust: 'Ajustar este mês',
  adjustForm: 'Valores deste mês',
  useDefault: 'Usar o planejamento padrão',
  saveError: 'Não foi possível salvar. Tente novamente.',
  economic: 'Saldo econômico',
  economicHelp: 'Renda pessoal − tudo o que está previsto no mês. Mostra se o plano fecha; não é o saldo da conta.',
}

export type BudgetSectionProps = {
  month: Month
  householdId: string
  items: readonly MonthItem[]
  /** Distributed from the Conta PJ to checking in the month (ADR-031). */
  profitDistributedCents: number
  /** The month is closed (T15). */
  closed?: boolean
  /** The closed flag or a close transfer changed: the month reloads. */
  onChanged?: () => void
  /** "Ver os itens" in the close sheet: go to the unpaid items. */
  onShowItems?: () => void
}

export default function BudgetSection({
  month,
  householdId,
  items,
  profitDistributedCents,
  closed = false,
  onChanged = () => undefined,
  onShowItems = () => undefined,
}: BudgetSectionProps) {
  const money = useMoneyText()
  // undefined = loading; null = failed
  const [loaded, setLoaded] = useState<{ month: Month; data: BudgetMonth | null } | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const [adjusting, setAdjusting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)

  useEffect(() => {
    let active = true
    getBudgetMonth(month).then(
      (data) => active && setLoaded({ month, data }),
      () => active && setLoaded({ month, data: null }),
    )
    return () => {
      active = false
    }
    // items: a new list means the month changed (an item paid, received, edited), so balances did too.
  }, [month, items, version])

  const reload = () => setVersion((value) => value + 1)

  async function run(action: () => Promise<unknown>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      setAdjusting(false)
      reload()
    } catch {
      setError(text.saveError)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  const data = loaded?.month === month ? loaded.data : undefined
  if (data === undefined) return <p className="t-body tone-neutral">{text.loading}</p>
  if (data === null) {
    return (
      <div role="alert" className="month-screen">
        <p className="t-body">{text.loadError}</p>
        <Button
          variant="secondary"
          onClick={() => {
            setLoaded(undefined)
            reload()
          }}
        >
          {text.retry}
        </Button>
      </div>
    )
  }

  const input = {
    groups: data.groups,
    items,
    dailySpentCents: data.dailySpentCents,
    cards: data.cards,
    savingsTransferredCents: data.savingsTransferredCents,
  }
  const budget = buildBudget({ ...input, monthValues: data.monthValues })
  const savings = budget.rows.find((row) => row.group.kind === 'savings')
  const projection =
    data.checkingBalanceCents === null
      ? null
      : projectMonthEnd({
          checkingBalanceCents: data.checkingBalanceCents,
          items,
          profitDistributedCents,
          cardsRemainingCents: data.cards.remainingCents,
          envelopeCents: budget.envelopeCents,
          dailySpentCents: data.dailySpentCents,
          savingsPlannedCents: savings?.plannedCents ?? 0,
          savingsTransferredCents: data.savingsTransferredCents,
        })
  const economicNegative = budget.economicBalanceCents < 0
  const save = (values: MonthValue[]) => void run(() => saveMonthValues(householdId, month, values))

  return (
    <section aria-label={text.section} className="month-screen">
      <ProjectionCard projection={projection} />

      <Card
        title={text.budget}
        help={<InfoTip title={text.budget} text={text.baseHelp} />}
        aside={<span className="num">{text.base(money(budget.baseCents))}</span>}
      >
        <p className="t-caption tone-neutral">{budget.hasOwnValues ? text.ownValues : text.defaultValues}</p>
        <div className="budget-legend">
          <Legend label={text.allocated} help={text.allocatedHelp} />
          <Legend label={text.planned} help={text.plannedHelp} />
          <Legend label={text.leftover} help={text.leftoverHelp} />
        </div>
        <ul className="item-list budget-list">
          {budget.rows.map((row) => (
            <BudgetGroupRow key={row.group.id} row={row} />
          ))}
        </ul>
        {budget.unallocatedCents > 0 && (
          <div className="budget-unallocated">
            <p className="t-label">{text.unallocated(money(budget.unallocatedCents))}</p>
            {savings && (
              <Button variant="ghost" disabled={busy} onClick={() => save(sendToSavings(budget))}>
                {text.sendToSavings}
              </Button>
            )}
          </div>
        )}
        {budget.unallocatedCents < 0 && budget.baseCents > 0 && (
          <p className="t-label tone-alert">{text.overBase(money(-budget.unallocatedCents))}</p>
        )}
        {error && !adjusting && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <Button
          variant="secondary"
          block
          onClick={() => {
            setError(null)
            setAdjusting(true)
          }}
        >
          {text.adjust}
        </Button>
      </Card>

      <Card
        title={text.economic}
        help={<InfoTip title={text.economic} text={text.economicHelp} />}
        aside={
          <span
            className={`num t-heading ${economicNegative ? 'tone-alert' : ''}`}
            aria-label={`${text.economic}: ${money(budget.economicBalanceCents)}`}
          >
            {economicNegative && '▲ '}
            {money(budget.economicBalanceCents)}
          </span>
        }
      >
        {null}
      </Card>

      <MonthClose
        month={month}
        householdId={householdId}
        items={items}
        figures={{
          savingsPlannedCents: savings?.plannedCents ?? 0,
          savingsTransferredCents: data.savingsTransferredCents,
          economicBalanceCents: budget.economicBalanceCents,
        }}
        checkingBalanceCents={data.checkingBalanceCents}
        closed={closed}
        onChanged={onChanged}
        onShowItems={onShowItems}
      />

      <BottomSheet open={adjusting} title={text.adjust} onClose={() => setAdjusting(false)}>
        <BudgetValuesForm
          label={text.adjustForm}
          input={input}
          initial={monthValuesOf(budget)}
          busy={busy}
          error={error}
          onSave={save}
        >
          {budget.hasOwnValues && (
            <Button variant="ghost" block disabled={busy} onClick={() => void run(() => resetMonthValues(month))}>
              {text.useDefault}
            </Button>
          )}
        </BudgetValuesForm>
      </BottomSheet>
    </section>
  )
}

function Legend({ label, help }: { label: string; help: string }) {
  return (
    <span className="budget-legend__item">
      {label}
      <InfoTip title={label} text={help} />
    </span>
  )
}

function BudgetGroupRow({ row }: { row: BudgetRow }) {
  const money = useMoneyText()
  const name = row.group.name
  const values: [string, number, boolean][] = [
    [text.allocated, row.allocatedCents, false],
    [text.planned, row.plannedCents, false],
    [text.paid, row.paidCents, false],
    [text.leftover, row.leftoverCents, row.over],
  ]
  return (
    <li className="budget-row" aria-label={name}>
      <div className="budget-row__head">
        <span className="budget-row__name">
          {text.groupTitle(name, formatShare(row.share))}
          {row.differsFromDefault && (
            <span className="t-caption tone-neutral">{text.defaultNote(formatValue(row.group.defaultValue, money))}</span>
          )}
        </span>
        {row.over && <span className="t-label tone-alert">{text.over(money(-row.leftoverCents))}</span>}
        {row.belowTarget && <span className="t-label tone-estimated">{text.belowTarget}</span>}
      </div>
      <dl className="budget-row__grid">
        {values.map(([label, cents, alert]) => (
          <div key={label}>
            <dt className="t-caption tone-neutral">{label}</dt>
            <dd className="t-label">
              <Money cents={cents} tone={alert ? 'alert' : 'default'} />
            </dd>
          </div>
        ))}
      </dl>
    </li>
  )
}

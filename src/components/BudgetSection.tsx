// Mês → Plano (SCREENS.md §2, T14): the month-end projection (ADR-025), then the budget groups
// (destinado · previsto · pago · sobra) with overspend alerts, the unallocated contributions %,
// the economic balance and "Ajustar % deste mês". Everything is computed on render from the
// month's items and what getBudgetMonth reads; a change anywhere in the month (items reloaded)
// or a "+ Gasto" (the screen remounts) reads it again.

import { useEffect, useRef, useState } from 'react'
import {
  getBudgetMonth,
  resetMonthPercentages,
  saveMonthPercentages,
  type BudgetMonth,
} from '../data/budget.ts'
import type { ProfitDistribution } from '../data/profitDistribution.ts'
import { buildBudget, type BudgetRow, type Percentages } from '../domain/budget.ts'
import type { Month } from '../domain/month.ts'
import { formatPercent } from '../domain/percent.ts'
import { projectMonthEnd } from '../domain/projection.ts'
import type { MonthItem } from '../domain/recurrence.ts'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { formatAmount } from '../ui/format.ts'
import { InfoTip } from '../ui/InfoTip.tsx'
import { BudgetPercentagesForm } from './BudgetPercentagesForm.tsx'
import { GROUP_LABELS } from './budgetLabels.ts'
import { ProjectionCard } from './ProjectionCard.tsx'

const text = {
  section: 'Plano',
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar o plano.',
  retry: 'Tentar de novo',
  budget: 'Planejamento',
  base: (amount: string) => `Base ${amount}`,
  baseHelp: 'Renda pessoal planejada do mês (pró-labore + saldo final).',
  ownPercent: 'Este mês usa % próprios.',
  defaultPercent: 'Este mês usa o planejamento padrão.',
  allocated: 'Destinado',
  allocatedHelp: '% da renda pessoal reservado para o grupo.',
  planned: 'Previsto',
  plannedHelp: 'O que você tem a pagar no mês.',
  paid: 'Pago',
  leftover: 'Sobra',
  leftoverHelp: 'Destinado − previsto.',
  groupTitle: (label: string, percent: string) => `${label} · ${percent}`,
  over: (amount: string) => `▲ ${amount} acima do destinado`,
  unallocated: 'Não destinado',
  unallocatedNote: 'O % de Contribuições, enquanto o mês não tem contribuições.',
  adjust: 'Ajustar % deste mês',
  adjustForm: 'Percentuais deste mês',
  useDefault: 'Usar o planejamento padrão',
  saveError: 'Não foi possível salvar. Tente novamente.',
  economic: 'Saldo econômico',
  economicHelp: 'Renda pessoal − tudo o que está previsto no mês. Mostra se o plano fecha; não é o saldo da conta.',
}

export type BudgetSectionProps = {
  month: Month
  householdId: string
  /** The household's default envelope. */
  envelopeCents: number
  items: readonly MonthItem[]
  profit: ProfitDistribution | null
}

export default function BudgetSection({ month, householdId, envelopeCents, items, profit }: BudgetSectionProps) {
  // undefined = loading; null = failed
  const [loaded, setLoaded] = useState<{ month: Month; data: BudgetMonth | null } | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const [adjusting, setAdjusting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)

  useEffect(() => {
    let active = true
    getBudgetMonth(month, envelopeCents).then(
      (data) => active && setLoaded({ month, data }),
      () => active && setLoaded({ month, data: null }),
    )
    return () => {
      active = false
    }
    // items: a new list means the month changed (an item paid, received, edited), so balances did too.
  }, [month, envelopeCents, items, version])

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

  const budget = buildBudget({
    items,
    percentages: data.percentages,
    envelopeCents: data.envelopeCents,
    dailySpentCents: data.dailySpentCents,
    cards: data.cards,
    savingsTransferredCents: data.savingsTransferredCents,
  })
  const savings = budget.rows.find((row) => row.group === 'savings')
  const projection =
    data.checkingBalanceCents === null
      ? null
      : projectMonthEnd({
          checkingBalanceCents: data.checkingBalanceCents,
          items,
          profitReceived: profit !== null,
          cardsRemainingCents: data.cards.remainingCents,
          envelopeCents: data.envelopeCents,
          dailySpentCents: data.dailySpentCents,
          savingsPlannedCents: savings?.plannedCents ?? 0,
          savingsTransferredCents: data.savingsTransferredCents,
        })
  const economicNegative = budget.economicBalanceCents < 0

  return (
    <section aria-label={text.section} className="month-screen">
      <ProjectionCard projection={projection} />

      <Card
        title={text.budget}
        help={<InfoTip title={text.budget} text={text.baseHelp} />}
        aside={<span className="num">{text.base(formatAmount(budget.baseCents))}</span>}
      >
        <p className="t-caption tone-neutral">{data.source === 'month' ? text.ownPercent : text.defaultPercent}</p>
        <div className="budget-legend">
          <Legend label={text.allocated} help={text.allocatedHelp} />
          <Legend label={text.planned} help={text.plannedHelp} />
          <Legend label={text.leftover} help={text.leftoverHelp} />
        </div>
        <ul className="item-list budget-list">
          {budget.rows.map((row) => (
            <BudgetGroupRow key={row.group} row={row} />
          ))}
          {budget.unallocated && (
            <li className="budget-row">
              <div className="budget-row__head">
                <span className="budget-row__name">
                  {text.groupTitle(text.unallocated, formatPercent(budget.unallocated.percent))}
                </span>
                <span
                  className="num t-heading"
                  aria-label={`${text.unallocated}: ${formatAmount(budget.unallocated.cents)}`}
                >
                  {formatAmount(budget.unallocated.cents)}
                </span>
              </div>
              <p className="t-caption tone-neutral">{text.unallocatedNote}</p>
            </li>
          )}
        </ul>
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
            aria-label={`${text.economic}: ${formatAmount(budget.economicBalanceCents)}`}
          >
            {economicNegative && '▲ '}
            {formatAmount(budget.economicBalanceCents)}
          </span>
        }
      >
        {null}
      </Card>

      <BottomSheet open={adjusting} title={text.adjust} onClose={() => setAdjusting(false)}>
        <BudgetPercentagesForm
          label={text.adjustForm}
          initial={data.percentages}
          busy={busy}
          error={error}
          onSave={(percentages: Percentages) => void run(() => saveMonthPercentages(householdId, month, percentages))}
        >
          {data.source === 'month' && (
            <Button variant="ghost" block disabled={busy} onClick={() => void run(() => resetMonthPercentages(month))}>
              {text.useDefault}
            </Button>
          )}
        </BudgetPercentagesForm>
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
  const label = GROUP_LABELS[row.group]
  const values: [string, number, boolean][] = [
    [text.allocated, row.allocatedCents, false],
    [text.planned, row.plannedCents, false],
    [text.paid, row.paidCents, false],
    [text.leftover, row.leftoverCents, row.over],
  ]
  return (
    <li className="budget-row" aria-label={label}>
      <div className="budget-row__head">
        <span className="budget-row__name">{text.groupTitle(label, formatPercent(row.percent))}</span>
        {row.over && <span className="t-label tone-alert">{text.over(formatAmount(-row.leftoverCents))}</span>}
      </div>
      <dl className="budget-row__grid">
        {values.map(([name, cents, alert]) => (
          <div key={name}>
            <dt className="t-caption tone-neutral">{name}</dt>
            <dd className={`num t-label${alert ? ' tone-alert' : ''}`}>{formatAmount(cents)}</dd>
          </div>
        ))}
      </dl>
    </li>
  )
}

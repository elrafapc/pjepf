// Relatórios → Onde economizar (T19, ADR-059): the month's spending split in essencial, supérfluo and
// sem classificação, and the superfluous categories ranked against their average. Everything is read
// from one SavingsData; the rules are in src/domain/necessity.ts.

import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { getCurrentHousehold } from '../data/household.ts'
import { getSavingsData, type SavingsData, type SpendingLine } from '../data/savings.ts'
import { formatShare } from '../domain/budget.ts'
import { categoryTransactions, type SuperfluousRow } from '../domain/necessity.ts'
import type { Month } from '../domain/month.ts'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { InfoTip } from '../ui/InfoTip.tsx'
import { Money } from '../ui/Money.tsx'
import { MonthPicker } from '../ui/MonthPicker.tsx'
import { SplitBar, type SplitPart } from '../ui/SplitBar.tsx'
import { necessityLabels } from './necessityLabels.ts'
import { useRetry } from './useRetry.ts'

const text = {
  monthLabel: 'Mês',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  loading: 'Carregando o mês',
  loadError: 'Não foi possível carregar o mês.',
  retry: 'Tentar de novo',
  emptyTitle: 'Nenhuma categoria classificada ainda',
  empty:
    'Diga quais categorias são essenciais e quais são supérfluas para ver onde dá para economizar.',
  classify: 'Classificar categorias',
  split: 'Essencial e supérfluo',
  splitHelp:
    'Os gastos com categoria do mês, separados pela classificação que você deu a cada categoria. Conta o que você lançou no dia a dia e as compras das faturas que vencem no mês. Pagar fatura, transferências e ajustes não são gasto.',
  splitLabel: 'Gastos do mês por classificação',
  total: 'Total do mês',
  noSpending: 'Nenhum gasto com categoria neste mês.',
  banner: (count: number) => `Classifique ${count} ${count === 1 ? 'categoria' : 'categorias'} para ver mais`,
  bannerAction: 'Classificar',
  ranking: 'Supérfluos do mês',
  rankingHelp:
    'As categorias supérfluas em que você mais gastou no mês, comparadas com a média dos últimos 3 meses fechados. Toque em uma categoria para ver os gastos.',
  noSuperfluous: 'Nenhum gasto supérfluo neste mês.',
  month: 'Neste mês',
  average: 'Média dos últimos meses fechados',
  noAverage: 'Sem média ainda: feche um mês anterior.',
  above: 'acima da média',
  below: 'abaixo da média',
  same: 'igual à média',
  transactions: (name: string) => `Gastos de ${name} no mês`,
  installment: (n: number, count: number) => `${n}/${count}`,
  noDescription: 'Sem descrição',
}

const PARTS: Record<'essential' | 'superfluous' | 'unclassified', { color: string; hatched?: boolean }> = {
  essential: { color: 'var(--chart-2)' },
  superfluous: { color: 'var(--chart-4)', hatched: true },
  unclassified: { color: 'var(--chart-6)' },
}

type Loaded = { month: Month; data: SavingsData | null; noHousehold?: boolean }

type SavingsTabProps = {
  month: Month
  onMonthChange: (month: Month) => void
}

export function SavingsTab({ month, onMonthChange }: SavingsTabProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [manual, setManual] = useState(0)
  const current = loaded?.month === month ? loaded : null
  // A failed load is asked again (offline, a deploy racing a migration).
  const attempt = useRetry(current !== null && current.data === null && !current.noHousehold)

  useEffect(() => {
    let active = true
    getCurrentHousehold()
      .then((household) => (household ? getSavingsData(month) : null))
      .then(
        (data) => active && setLoaded(data ? { month, data } : { month, data: null, noHousehold: true }),
        () => active && setLoaded({ month, data: null }),
      )
    return () => {
      active = false
    }
  }, [month, attempt, manual])

  return (
    <div className="year-stack">
      <MonthPicker month={month} onChange={onMonthChange} />
      {current === null ? (
        <div className="year-stack" aria-busy="true" role="status" aria-label={text.loading}>
          {[0, 1].map((key) => (
            <Card key={key}>
              <div className="skeleton skeleton--line" style={{ width: '40%' }} />
              <div className="skeleton skeleton--block" style={{ marginTop: 'var(--space-3)' }} />
            </Card>
          ))}
        </div>
      ) : current.noHousehold ? (
        <p className="t-body tone-neutral">{text.noHousehold}</p>
      ) : current.data === null ? (
        <div role="alert" className="year-stack">
          <p className="t-body">{text.loadError}</p>
          <Button variant="secondary" onClick={() => setManual(manual + 1)}>
            {text.retry}
          </Button>
        </div>
      ) : (
        <SavingsView data={current.data} month={month} />
      )}
    </div>
  )
}

function SavingsView({ data, month }: { data: SavingsData; month: Month }) {
  const { report } = data
  if (!report.anyClassified) {
    return (
      <Card title={text.emptyTitle}>
        <p className="t-body">{text.empty}</p>
        <Link to="/mais/categorias" className="btn btn--primary">
          {text.classify}
        </Link>
      </Card>
    )
  }

  const nameOf = (id: string) => data.categories.find((category) => category.id === id)?.name ?? ''
  const parts: SplitPart[] = (['essential', 'superfluous', 'unclassified'] as const).map((key) => ({
    key,
    name: necessityLabels[key],
    cents: report[key].cents,
    ...PARTS[key],
  }))

  return (
    <>
      {report.unclassifiedCount > 0 && (
        <div className="savings-banner" role="note">
          <span className="t-label">{text.banner(report.unclassifiedCount)}</span>
          <Link to="/mais/categorias" className="btn btn--secondary">
            {text.bannerAction}
          </Link>
        </div>
      )}

      <Card title={text.split} help={<InfoTip title={text.split} text={text.splitHelp} />}>
        {report.totalCents === 0 ? (
          <p className="card__empty">{text.noSpending}</p>
        ) : (
          <>
            <SplitBar parts={parts} label={text.splitLabel} />
            <ul className="split-legend">
              {parts.map((part) => (
                <li key={part.key} className="split-legend__row">
                  <span
                    className={`split-legend__mark${part.hatched ? ' split-legend__mark--hatched' : ''}`}
                    style={{ ['--mark' as string]: part.color }}
                    aria-hidden="true"
                  />
                  <span className="t-body split-legend__name">{part.name}</span>
                  <span className="t-heading">
                    <Money cents={part.cents} />
                  </span>
                  <span className="t-caption tone-neutral split-legend__share">
                    {formatShare(report[part.key as 'essential'].share ?? 0)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="t-caption tone-neutral split-total">
              {text.total}: <Money cents={report.totalCents} />
            </p>
          </>
        )}
      </Card>

      <Card title={text.ranking} help={<InfoTip title={text.ranking} text={text.rankingHelp} />}>
        {report.superfluousCategories.length === 0 ? (
          <p className="card__empty">{text.noSuperfluous}</p>
        ) : (
          <ul className="item-list">
            {report.superfluousCategories.map((row) => (
              <SuperfluousItem key={row.categoryId} row={row} month={month} data={data} name={nameOf(row.categoryId)} />
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

function Variation({ cents }: { cents: number }) {
  if (cents === 0) return <span className="t-caption tone-neutral">= {text.same}</span>
  return cents > 0 ? (
    <span className="t-caption">
      ▲ <Money cents={cents} tone="alert" /> {text.above}
    </span>
  ) : (
    <span className="t-caption tone-neutral">
      ▼ <Money cents={-cents} tone="muted" /> {text.below}
    </span>
  )
}

function SuperfluousItem({ row, month, data, name }: { row: SuperfluousRow; month: Month; data: SavingsData; name: string }) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const lines: SpendingLine[] = open ? categoryTransactions(data.lines, month, row.categoryId, data.checkingId, data.cardIds) : []
  return (
    <li className="savings-item">
      <button type="button" className="savings-item__head" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
        <span className="savings-item__top">
          <span className="t-body savings-item__name">{name}</span>
          <span className="t-heading">
            <Money cents={row.cents} />
          </span>
        </span>
        <span className="savings-item__sub">
          {row.averageCents === null || row.variationCents === null ? (
            <span className="t-caption tone-neutral">{text.noAverage}</span>
          ) : (
            <>
              <span className="t-caption tone-neutral">
                {text.average}: <Money cents={row.averageCents} tone="muted" />
              </span>
              <Variation cents={row.variationCents} />
            </>
          )}
        </span>
      </button>
      {open && (
        <ul id={listId} className="savings-lines" aria-label={text.transactions(name)}>
          {lines.map((line) => (
            <li key={line.id} className="savings-lines__row">
              <span className="t-caption tone-neutral num">{line.date.slice(8, 10)}/{line.date.slice(5, 7)}</span>
              <span className="t-body savings-lines__what">
                {line.description ?? text.noDescription}
                {line.installmentNumber !== null && line.installmentCount !== null && line.installmentCount > 1 && (
                  <span className="t-caption tone-neutral"> · {text.installment(line.installmentNumber, line.installmentCount)}</span>
                )}
              </span>
              <span className="t-body">
                <Money cents={-line.amountCents} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

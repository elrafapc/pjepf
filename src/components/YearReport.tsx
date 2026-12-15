// Relatórios → Ano (T18, ADR-058): the sections of the year. Everything is read from a YearReport; the
// screen only lays it out. Amounts go through Money / useMoneyText, so "ocultar valores" covers them.

import { Link } from 'react-router-dom'
import { formatShare } from '../domain/budget.ts'
import { monthLabel } from '../domain/month.ts'
import type { YearReport as Report, YearMonth } from '../domain/year.ts'
import { Badge } from '../ui/Badge.tsx'
import { Card } from '../ui/Card.tsx'
import { InfoTip } from '../ui/InfoTip.tsx'
import { MiniBars } from '../ui/MiniBars.tsx'
import { Money } from '../ui/Money.tsx'
import { PairBars } from '../ui/PairBars.tsx'
import { StatCard } from '../ui/StatCard.tsx'
import { useIsPhone } from '../ui/useIsPhone.ts'
import { CategoryFlow } from './CategoryFlow.tsx'

const text = {
  noData: 'Sem dados neste ano.',
  summary: 'Resumo do ano',
  summaryHelp:
    'Soma dos meses do ano, a partir do primeiro mês com dados. Gasto = contas fixas e outras saídas, faturas dos cartões que vencem no mês e o dia a dia. Pagamento de fatura e transferências não são gasto.',
  income: 'Renda pessoal',
  spending: 'Gastos',
  saved: 'Guardado',
  average: 'Gasto médio por mês',
  rate: 'Taxa de poupança',
  rateHint: 'Guardado ÷ renda pessoal',
  noIncome: 'Sem renda no ano',
  yields: 'Rendimentos das caixinhas',
  yieldsHint: 'À parte: não entram na renda nem no guardado',
  forecastNote: 'Os meses previstos entram na soma com os valores do plano.',

  byMonth: 'Mês a mês',
  byMonthHelp:
    'Meses com "previsto" mostram os valores do plano, ainda sem lançamentos. Nos outros, o dia a dia é o que você lançou. Sobra = renda − gastos − guardado. Toque no mês para abri-lo.',
  byMonthTable: 'Tabela mês a mês',
  chartLabel: 'Renda e gastos por mês',
  forecast: 'previsto',
  month: 'Mês',
  leftover: 'Sobra',
  yearTotal: 'Total do ano',
  byGroup: 'Ver por grupo',
  openMonth: (label: string) => `Abrir ${label}`,

  categories: 'Para onde foi o ano',
  categoriesHelp:
    'Gastos com categoria: o dia a dia e as compras no cartão (cada parcela no mês da fatura). Contas fixas, pagamentos de fatura e transferências ficam de fora.',
  spent: 'Gastos',
  nothingSpent: 'Nenhum gasto com categoria neste ano.',

  cards: 'Faturas dos cartões',
  cardsHelp: 'O que cada fatura cobra, pelo mês em que vence. Cartões arquivados com fatura no ano também aparecem.',
  cardsTable: 'Tabela de faturas por cartão',
  noCards: 'Nenhuma fatura neste ano.',
  cardBars: (name: string) => `Faturas de ${name} por mês de vencimento`,

  business: 'Empresa',
  businessHelp:
    'Receita, custos (o pró-labore entra aqui) e lucro da empresa em cada mês, como na aba Entradas do Mês.',
  businessTable: 'Tabela da empresa',
  revenue: 'Receita',
  costs: 'Custos',
  profit: 'Lucro',
}

const dash = '—'
const shortLabel = (month: string) => monthLabel(month).split('/')[0]!
type MonthTab = 'plano' | 'entradas' | 'cartoes'
const monthLink = (month: string, tab: MonthTab) => `/mes/${month.slice(0, 7)}?aba=${tab}`

function MonthCell({ row, tab }: { row: YearMonth; tab: MonthTab }) {
  const label = monthLabel(row.month)
  return (
    <th scope="row">
      <Link to={monthLink(row.month, tab)} className="year-table__month" aria-label={text.openMonth(label)}>
        {label}
        {row.state === 'forecast' && <Badge tone="neutral">{text.forecast}</Badge>}
      </Link>
    </th>
  )
}

function Cents({ cents, empty, alert = false }: { cents: number; empty: boolean; alert?: boolean }) {
  if (empty) return <span aria-label="sem dados">{dash}</span>
  return <Money cents={cents} tone={alert && cents < 0 ? 'alert' : 'default'} />
}

export function YearReport({ report }: { report: Report }) {
  const { summary } = report
  if (summary.monthsCounted === 0) {
    return (
      <Card>
        <p className="card__empty">{text.noData}</p>
      </Card>
    )
  }
  return (
    <div className="year-stack">
      <Summary report={report} />
      <ByMonth report={report} />
      <Categories report={report} />
      <CardStatements report={report} />
      {report.business && <Business report={report} />}
    </div>
  )
}

function Summary({ report: { summary } }: { report: Report }) {
  return (
    <Card title={text.summary} help={<InfoTip title={text.summary} text={text.summaryHelp} />}>
      <div className="year-grid">
        <StatCard label={text.income} amount={summary.incomeCents} />
        <StatCard label={text.spending} amount={summary.spendingCents} />
        <StatCard label={text.saved} amount={summary.savedCents} />
        <StatCard label={text.average} amount={summary.averageSpendingCents ?? 0} />
        <section className="card" aria-labelledby="year-rate">
          <h2 id="year-rate" className="stat__label">
            {text.rate}
          </h2>
          <p className="stat__amount num">{summary.savingsRateShare === null ? dash : formatShare(summary.savingsRateShare)}</p>
          <p className="stat__hint tone-neutral">{summary.savingsRateShare === null ? text.noIncome : text.rateHint}</p>
        </section>
        <StatCard label={text.yields} amount={summary.yieldCents} hint={text.yieldsHint} />
      </div>
      {summary.includesForecast && <p className="t-caption tone-neutral year-note">{text.forecastNote}</p>}
    </Card>
  )
}

/** Phone: each month as a compact card; the breakdown by group opens on demand. */
function MonthCards({ report }: { report: Report }) {
  const { months, groups, summary } = report
  return (
    <ul className="year-months" aria-label={text.byMonthTable}>
      {months.map((row) => {
        const empty = row.state === 'empty'
        return (
          <li key={row.month} className="year-months__item">
            <div className="year-months__head">
              <Link to={monthLink(row.month, 'plano')} className="year-table__month" aria-label={text.openMonth(monthLabel(row.month))}>
                {monthLabel(row.month)}
                {row.state === 'forecast' && <Badge tone="neutral">{text.forecast}</Badge>}
              </Link>
            </div>
            <dl className="year-months__figures">
              <div>
                <dt>{text.income}</dt>
                <dd><Cents cents={row.incomeCents} empty={empty} /></dd>
              </div>
              <div>
                <dt>{text.spending}</dt>
                <dd><Cents cents={row.spendingCents} empty={empty} /></dd>
              </div>
              <div>
                <dt>{text.saved}</dt>
                <dd><Cents cents={row.savedCents} empty={empty} /></dd>
              </div>
              <div>
                <dt>{text.leftover}</dt>
                <dd><Cents cents={row.leftoverCents} empty={empty} alert /></dd>
              </div>
            </dl>
            {!empty && (
              <details className="year-months__groups">
                <summary>{text.byGroup}</summary>
                <dl className="year-months__figures">
                  {groups.map((group) => (
                    <div key={group.id}>
                      <dt>{group.name}</dt>
                      <dd><Money cents={row.byGroup[group.id] ?? 0} /></dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </li>
        )
      })}
      <li className="year-months__item year-months__item--total">
        <div className="year-months__head t-heading">{text.yearTotal}</div>
        <dl className="year-months__figures">
          <div>
            <dt>{text.income}</dt>
            <dd><Money cents={summary.incomeCents} /></dd>
          </div>
          <div>
            <dt>{text.spending}</dt>
            <dd><Money cents={summary.spendingCents} /></dd>
          </div>
          <div>
            <dt>{text.saved}</dt>
            <dd><Money cents={summary.savedCents} /></dd>
          </div>
          <div>
            <dt>{text.leftover}</dt>
            <dd><Money cents={summary.leftoverCents} tone={summary.leftoverCents < 0 ? 'alert' : 'default'} /></dd>
          </div>
        </dl>
      </li>
    </ul>
  )
}

function ByMonth({ report }: { report: Report }) {
  const { months, groups, summary } = report
  const phone = useIsPhone()
  return (
    <Card title={text.byMonth} help={<InfoTip title={text.byMonth} text={text.byMonthHelp} />}>
      <PairBars
        label={text.chartLabel}
        firstName={text.income}
        secondName={text.spending}
        firstColor="var(--chart-1)"
        secondColor="var(--chart-4)"
        forecastLabel={text.forecast}
        bars={months.map((row) => ({
          label: shortLabel(row.month),
          first: row.incomeCents,
          second: row.spendingCents,
          forecast: row.state === 'forecast',
          empty: row.state === 'empty',
        }))}
      />
      {phone ? (
        <MonthCards report={report} />
      ) : (
      <div className="year-table-scroll" tabIndex={0} role="region" aria-label={text.byMonthTable}>
        <table className="year-table">
          <thead>
            <tr>
              <th scope="col">{text.month}</th>
              <th scope="col">{text.income}</th>
              {groups.map((group) => (
                <th key={group.id} scope="col">
                  {group.name}
                </th>
              ))}
              <th scope="col">{text.saved}</th>
              <th scope="col">{text.leftover}</th>
            </tr>
          </thead>
          <tbody>
            {months.map((row) => {
              const empty = row.state === 'empty'
              return (
                <tr key={row.month}>
                  <MonthCell row={row} tab="plano" />
                  <td>
                    <Cents cents={row.incomeCents} empty={empty} />
                  </td>
                  {groups.map((group) => (
                    <td key={group.id}>
                      <Cents cents={row.byGroup[group.id] ?? 0} empty={empty} />
                    </td>
                  ))}
                  <td>
                    <Cents cents={row.savedCents} empty={empty} />
                  </td>
                  <td>
                    <Cents cents={row.leftoverCents} empty={empty} alert />
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{text.yearTotal}</th>
              <td>
                <Money cents={summary.incomeCents} />
              </td>
              {groups.map((group) => (
                <td key={group.id}>
                  <Money cents={summary.byGroup[group.id] ?? 0} />
                </td>
              ))}
              <td>
                <Money cents={summary.savedCents} />
              </td>
              <td>
                <Money cents={summary.leftoverCents} tone={summary.leftoverCents < 0 ? 'alert' : 'default'} />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      )}
    </Card>
  )
}

function Categories({ report }: { report: Report }) {
  return (
    <Card title={text.categories} help={<InfoTip title={text.categories} text={text.categoriesHelp} />}>
      {report.categories.length === 0 ? (
        <p className="card__empty">{text.nothingSpent}</p>
      ) : (
        <CategoryFlow
          slices={report.categories}
          nameOf={(id) => report.categoryNames[id]}
          centerLabel={text.spent}
          listLabel={text.categories}
        />
      )}
    </Card>
  )
}

function CardStatements({ report }: { report: Report }) {
  const { cards, months } = report
  if (cards.length === 0) {
    return (
      <Card title={text.cards} help={<InfoTip title={text.cards} text={text.cardsHelp} />}>
        <p className="card__empty">{text.noCards}</p>
      </Card>
    )
  }
  // One scale for every card, so the bars can be compared (as in Início).
  const max = Math.max(1, ...cards.flatMap((card) => card.months.map((cents) => cents ?? 0)))
  return (
    <Card title={text.cards} help={<InfoTip title={text.cards} text={text.cardsHelp} />}>
      <div className="year-grid">
        {cards.map((card) => (
          <div key={card.id}>
            <p className="t-heading">
              <span className="year-card-mark" style={{ background: `var(--account-${card.color})` }} aria-hidden="true" />
              {card.name} · <Money cents={card.totalCents} />
            </p>
            <MiniBars
              label={text.cardBars(card.name)}
              max={max}
              color={`var(--account-${card.color})`}
              bars={months.map((row, index) => ({ label: shortLabel(row.month), cents: card.months[index] ?? 0 }))}
            />
          </div>
        ))}
      </div>
      <div className="year-table-scroll" tabIndex={0} role="region" aria-label={text.cardsTable}>
        <table className="year-table">
          <thead>
            <tr>
              <th scope="col">{text.month}</th>
              {cards.map((card) => (
                <th key={card.id} scope="col">
                  <span className="year-card-mark" style={{ background: `var(--account-${card.color})` }} aria-hidden="true" />
                  {card.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map((row, index) => (
              <tr key={row.month}>
                <MonthCell row={row} tab="cartoes" />
                {cards.map((card) => (
                  <td key={card.id}>
                    {card.months[index] === null || card.months[index] === undefined ? dash : <Money cents={card.months[index]!} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{text.yearTotal}</th>
              {cards.map((card) => (
                <td key={card.id}>
                  <Money cents={card.totalCents} />
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  )
}

function Business({ report }: { report: Report }) {
  const business = report.business!
  return (
    <Card title={text.business} help={<InfoTip title={text.business} text={text.businessHelp} />}>
      <div className="year-table-scroll" tabIndex={0} role="region" aria-label={text.businessTable}>
        <table className="year-table">
          <thead>
            <tr>
              <th scope="col">{text.month}</th>
              <th scope="col">{text.revenue}</th>
              <th scope="col">{text.costs}</th>
              <th scope="col">{text.profit}</th>
            </tr>
          </thead>
          <tbody>
            {report.months.map((row, index) => {
              const empty = row.state === 'empty'
              const values = business.months[index]!
              return (
                <tr key={row.month}>
                  <MonthCell row={row} tab="entradas" />
                  <td>
                    <Cents cents={values.revenueCents} empty={empty} />
                  </td>
                  <td>
                    <Cents cents={values.costsCents} empty={empty} />
                  </td>
                  <td>
                    <Cents cents={values.profitCents} empty={empty} alert />
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{text.yearTotal}</th>
              <td>
                <Money cents={business.revenueCents} />
              </td>
              <td>
                <Money cents={business.costsCents} />
              </td>
              <td>
                <Money cents={business.profitCents} tone={business.profitCents < 0 ? 'alert' : 'default'} />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  )
}

export function YearSkeleton() {
  return (
    <div className="year-stack" aria-busy="true" role="status" aria-label="Carregando o ano">
      {[0, 1, 2].map((key) => (
        <Card key={key}>
          <div className="skeleton skeleton--line" style={{ width: '40%' }} />
          <div className="skeleton skeleton--block" style={{ marginTop: 'var(--space-3)' }} />
        </Card>
      ))}
    </div>
  )
}

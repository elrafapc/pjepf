// Início (SCREENS.md §1, ADR-038): the month at a glance. A 12-column grid from 1024px, the same
// blocks stacked below it. Every figure comes from the same readers and domain rules as Mês and
// Contas; the only thing changed from here is a profit distribution.

import { useEffect, useId, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useSearchParams } from 'react-router-dom'
import { accountColor } from '../domain/accountColor.ts'
import { GoalBar } from '../components/AccountSheets.tsx'
import { BalanceInsight } from '../components/BalanceInsight.tsx'
import { formatValue } from '../components/budgetFormat.ts'
import { FirstSteps } from '../components/FirstSteps.tsx'
import { DistributionSheet } from '../components/IncomeSection.tsx'
import { SetupHint } from '../components/SetupHint.tsx'
import { useIsAdmin } from '../components/useIsAdmin.ts'
import { useSetup } from '../components/useSetup.ts'
import { useWeeklyBackup } from '../components/useWeeklyBackup.ts'
import { WeekPace } from '../components/WeekPace.tsx'
import { NoBusinessAccountError, NoCheckingAccountError, type Account } from '../data/accounts.ts'
import { isCard, type Card } from '../data/cards.ts'
import { getDashboard, type DashboardData } from '../data/dashboard.ts'
import { getCurrentHousehold } from '../data/household.ts'
import { createDistribution, DistributionTooLargeError, type DistributionInput } from '../data/profitDistribution.ts'
import { localDate } from '../data/transactions.ts'
import { formatShare, shareOf, type Budget, type BudgetGroup, type BudgetRow } from '../domain/budget.ts'
import { netProfit, personalToReceive, suggestedDistribution } from '../domain/business.ts'
import { envelopeRemaining } from '../domain/daily.ts'
import { cardOutlook, dueStatus, hasMonthData, runningBalance, type CardOutlook } from '../domain/dashboard.ts'
import { currentMonth, isMonth, monthLabel, type Month } from '../domain/month.ts'
import {
  buildMonthPlan,
  daysLeftInMonth,
  isUnidentifiedHigh,
  unidentified,
  unpaidBills,
  type Bill,
  type MonthPlan,
} from '../domain/overview.ts'
import { percentCaption } from '../domain/percent.ts'
import { isOnboardingSuggestion, type SetupFacts } from '../domain/setup.ts'
import { categorySpending, neverGroupedIds, type SpendingMode } from '../domain/reports.ts'
import { weeklyPace } from '../domain/weekly.ts'
import { Badge } from '../ui/Badge.tsx'
import { Button } from '../ui/Button.tsx'
import { DashCard } from '../ui/DashCard.tsx'
import { Donut } from '../ui/Donut.tsx'
import { DueDate } from '../ui/DueDate.tsx'
import { shortDate } from '../ui/format.ts'
import { useHeaderSlots } from '../ui/headerSlots.ts'
import { InfoTip } from '../ui/InfoTip.tsx'
import { MiniBars } from '../ui/MiniBars.tsx'
import { Money } from '../ui/Money.tsx'
import { MonthPicker } from '../ui/MonthPicker.tsx'
import { PlanBar } from '../ui/PlanBar.tsx'
import { Sparkline } from '../ui/Sparkline.tsx'
import { Tabs } from '../ui/Tabs.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'

const text = {
  title: 'Início',
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar o resumo.',
  retry: 'Tentar de novo',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  toAdmin: 'Abrir o Admin',
  backupPending: '● Backup da semana pendente ·',
  backupNow: 'Fazer agora',
  economic: 'Saldo econômico',
  noData: 'Sem dados neste mês',
  goToAccounts: 'Cadastrar em Contas',

  checking: 'Conta corrente',
  noChecking: 'Nenhuma conta corrente ainda.',
  reconcile: 'Conferir saldo',
  projection: 'Projeção no fim do mês:',
  short: (amount: string) => `▲ Vai faltar ${amount}`,
  daily: 'Dia a dia',
  spentOf: (spent: string, envelope: string) => `${spent} de ${envelope}`,
  remaining: (amount: string) => `${amount} restantes`,
  overEnvelope: (amount: string) => `▲ Passou ${amount} do envelope`,
  days: (count: number) => (count === 1 ? '1 dia até o fim do mês' : `${count} dias até o fim do mês`),

  flow: 'Para onde foi o dinheiro',
  spent: 'Gastos',
  flowModes: 'Quais gastos mostrar',
  modes: { daily: 'Dia a dia', cards: 'Cartões', all: 'Tudo' },
  otherCategories: (count: number) => `Demais categorias (${count})`,
  noCategory: 'Categoria removida',
  nothingSpent: 'Nenhum gasto lançado neste mês',

  toPay: 'A pagar',
  count: (count: number) => (count === 1 ? '1 item' : `${count} itens`),
  nothingToPay: '✓ Nada a pagar neste mês.',
  fixed: 'Fixa',
  other: 'Outra saída',
  statement: 'Fatura do cartão',
  late: 'Atrasado',
  today: 'Vence hoje',
  inDays: (days: number) => (days === 1 ? 'Vence em 1 dia' : `Vence em ${days} dias`),
  noDate: 'Sem data',
  seeMonth: 'Ver no Mês',

  toReceive: 'A receber',
  forYou: 'Para você',
  forYouHelp: 'Salário e pró-labore ainda não recebidos + saldo final ainda não distribuído. Receita do CNPJ não entra.',
  forYouSalaryHelp: 'Salário ainda não recebido.',
  nothingToReceive: '✓ Nada a receber neste mês.',
  revenue: 'Receita do CNPJ → Conta PJ',
  salary: 'Pró-labore',
  clt: 'Salário → Conta corrente',
  available: 'Conta PJ · disponível para distribuir',
  distribute: 'Distribuir',
  seeIncome: 'Ver entradas',
  noBusiness: 'Nenhuma Conta PJ ainda.',
  needBusiness: 'Cadastre a Conta PJ em Contas para registrar distribuições.',
  needChecking: 'Cadastre a conta corrente em Contas.',
  tooLarge: (amount: string) => `A Conta PJ tem ${amount}.`,
  saveError: 'Não foi possível salvar. Tente de novo.',

  cards: 'Cartões',
  allStatements: 'Ver todas as faturas',
  noCards: 'Nenhum cartão ainda.',
  status: { open: 'Aberta', closed: 'Fechada', paid: 'Paga', none: 'Sem registro' },
  currentStatement: (date: string) => `Fatura do mês · vence ${date}`,
  bars: (name: string) => `Próximas faturas de ${name}`,
  barsCaption: 'Próximos 6 meses · parcelas já assumidas',
  committed: 'Comprometido nos próximos 6 meses',

  plan: 'Planejamento',
  planLegend: 'barra = pago · traço = previsto · fim = destinado',
  standard: (value: string) => `(padrão ${value})`,
  barLabel: (name: string, paid: string, planned: string, allocated: string) =>
    `${name}: pago ${paid}, previsto ${planned}, destinado ${allocated}`,
  passed: (amount: string) => `▲ passou ${amount}`,
  missing: (amount: string) => `▲ faltam ${amount}`,
  toTransfer: (amount: string) => `a transferir ${amount}`,
  leftover: (amount: string) => `sobra ${amount}`,
  openPlan: 'Ver o plano do mês',

  savings: 'Caixinhas',
  noSavings: 'Nenhuma caixinha ainda.',
  unidentified: 'Não identificado no mês',
  unidentifiedCaption: 'Diferença entre o banco e o que foi lançado',
  unidentifiedHelp: 'Diferenças lançadas em "Conferir saldo" e "Informar fatura real" neste mês.',
  unidentifiedHigh: '● Acima de 5% do envelope do dia a dia',
}

const ITEM_GROUP_COLORS = ['var(--chart-2)', 'var(--chart-3)', 'var(--chart-6)']
const KIND_COLORS = { cards: 'var(--chart-1)', daily: 'var(--chart-4)', savings: 'var(--chart-5)' }
const CATEGORY_COLORS = [1, 2, 3, 4, 5, 6].map((n) => `var(--chart-${n})`)
// Six chart colors go to the top categories; the bucket of the others is a warm neutral, apart
// from the grays that a category such as "Outros" may get.
const OTHER_CATEGORIES_COLOR = 'var(--chart-rest)'
const SPENDING_MODES: SpendingMode[] = ['daily', 'cards', 'all']

const itemGroupColor = (index: number) => ITEM_GROUP_COLORS[index % ITEM_GROUP_COLORS.length]!

type MonthTab = 'entradas' | 'saidas' | 'plano'
const monthLink = (month: Month, tab: MonthTab) => `/mes/${month.slice(0, 7)}?aba=${tab}`

function monthFromParam(param: string | null): Month {
  const month = `${param ?? ''}-01`
  return isMonth(month) ? month : currentMonth()
}

function planOf({ budgetMonth, items, business }: DashboardData): MonthPlan {
  return buildMonthPlan({
    groups: budgetMonth.groups,
    monthValues: budgetMonth.monthValues,
    items,
    dailySpentCents: budgetMonth.dailySpentCents,
    cards: budgetMonth.cards,
    savingsTransferredCents: budgetMonth.savingsTransferredCents,
    checkingBalanceCents: budgetMonth.checkingBalanceCents,
    profitDistributedCents: business.distributedCents,
  })
}

export default function Dashboard() {
  const { bannerVisible, openPrompt } = useWeeklyBackup()
  const slots = useHeaderSlots()
  // The month lives in the URL, so it survives the remount after a "+ Gasto".
  const [searchParams, setSearchParams] = useSearchParams()
  const month = monthFromParam(searchParams.get('mes'))
  // data: null = failed. noHousehold: a signed-in user who belongs to no household yet (e.g. an admin, ADR-049).
  const [loaded, setLoaded] = useState<{ month: Month; data: DashboardData | null; noHousehold?: boolean } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    getCurrentHousehold()
      .then((household) => (household ? getDashboard(month) : null))
      .then(
        (data) => active && setLoaded(data ? { month, data } : { month, data: null, noHousehold: true }),
        () => active && setLoaded({ month, data: null }),
      )
    return () => {
      active = false
    }
  }, [month, attempt])

  const data = loaded?.month === month ? loaded.data : undefined
  const setup = useSetup(loaded)
  const noHousehold = loaded?.month === month && loaded.noHousehold === true
  if (noHousehold) return <NoHousehold />
  const plan = data ? planOf(data) : null
  // Before the household's first month there is nothing to compute a balance from.
  const withData = data ? hasMonthData(month, data.startMonth, localDate()) : true

  const picker = (
    <MonthPicker month={month} onChange={(value) => setSearchParams({ mes: value.slice(0, 7) }, { replace: true })} />
  )
  const pill = plan &&
    (withData ? (
      <EconomicPill month={month} budget={plan.budget} />
    ) : (
      <div className="economic-pill">
        <span>{text.economic}</span>
        <strong>{text.noData}</strong>
      </div>
    ))

  return (
    <div className="month-screen">
      <h1 className="visually-hidden">{text.title}</h1>
      {bannerVisible && (
        <div className="backup-banner">
          <span className="t-label">{text.backupPending}</span>
          <Button variant="ghost" onClick={openPrompt}>
            {text.backupNow}
          </Button>
        </div>
      )}
      <FirstSteps facts={setup} />
      {/* On a computer the month and the balance live in the top bar. */}
      {slots ? (
        <>
          {slots.month && createPortal(picker, slots.month)}
          {slots.aside && createPortal(pill, slots.aside)}
        </>
      ) : (
        <>
          <div className="month-heading">{picker}</div>
          {pill}
        </>
      )}
      {data === undefined && <p className="t-body tone-neutral">{text.loading}</p>}
      {data === null && (
        <div role="alert" className="month-screen">
          <p className="t-body">{text.loadError}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setLoaded(null)
              setAttempt((value) => value + 1)
            }}
          >
            {text.retry}
          </Button>
        </div>
      )}
      {data && plan && (
        // A reload after a change keeps the screen: only the month change shows "Carregando".
        <Overview month={month} data={data} plan={plan} setup={setup} withData={withData} onChanged={() => setAttempt((value) => value + 1)} />
      )}
    </div>
  )
}

function EconomicPill({ month, budget }: { month: Month; budget: Budget }) {
  const money = useMoneyText()
  const cents = budget.economicBalanceCents
  const negative = cents < 0
  return (
    <div className={negative ? 'economic-pill economic-pill--negative' : 'economic-pill'}>
      <span>{text.economic}</span>
      <strong className="num">
        {negative ? '▼' : '▲'} {money(Math.abs(cents))}
      </strong>
      <BalanceInsight budget={budget} planLink={monthLink(month, 'plano')} />
    </div>
  )
}

type OverviewProps = {
  month: Month
  data: DashboardData
  plan: MonthPlan
  /** For the hints; null while unknown. */
  setup: SetupFacts | null
  withData: boolean
  onChanged: () => void
}

function Overview({ month, data, plan, setup, withData, onChanged }: OverviewProps) {
  const { accounts, balances } = data
  const checking = accounts.find((account) => account.type === 'checking') ?? null
  const cards = accounts.filter(isCard)
  const boxes = accounts.filter((account) => account.type === 'savings')
  const today = localDate()

  const unknown = unidentified(
    data.monthTransactions,
    data.statementTransactions,
    checking?.id ?? null,
    cards.map((card) => card.id),
    month,
  )

  return (
    <div className="dash">
      <CheckingBlock month={month} data={data} plan={plan} setup={setup} checking={checking} today={today} />
      <FlowBlock month={month} data={data} checking={checking} />
      <PayBlock month={month} bills={unpaidBills(data.items, cards, data.statementTransactions, month)} setup={setup} today={today} />
      <ReceiveBlock month={month} data={data} onChanged={onChanged} />
      <CardsBlock month={month} cards={cards} data={data} setup={setup} today={today} />
      <PlanBlock
        month={month}
        budget={plan.budget}
        withData={withData}
        suggestion={isOnboardingSuggestion(data.budgetMonth.groups) && !plan.budget.hasOwnValues}
      />
      <div className="dash-stack span-5">
        <SavingsBlock boxes={boxes} balances={balances} setup={setup} />
        {unknown.totalCents !== 0 && (
          <DashCard
            title={text.unidentified}
            help={<InfoTip title={text.unidentified} text={text.unidentifiedHelp} />}
            aside={<Money cents={unknown.totalCents} />}
            className={isUnidentifiedHigh(unknown.totalCents, plan.budget.envelopeCents) ? 'dash-card--attention' : undefined}
          >
            <p className="t-caption">{text.unidentifiedCaption}</p>
            {isUnidentifiedHigh(unknown.totalCents, plan.budget.envelopeCents) && (
              <p className="card__note tone-estimated">{text.unidentifiedHigh}</p>
            )}
          </DashCard>
        )}
      </div>
      {/* T22: the goals panel goes here. */}
    </div>
  )
}

/** A missing account, card or box: one line and the way to create it. */
function Empty({ message }: { message: string }) {
  return (
    <>
      <p className="card__empty">{message}</p>
      <Link to="/contas" className="dash-link">
        {text.goToAccounts}
      </Link>
    </>
  )
}

type CheckingBlockProps = {
  month: Month
  data: DashboardData
  plan: MonthPlan
  setup: SetupFacts | null
  checking: Account | null
  today: string
}

function CheckingBlock({ month, data, plan, setup, checking, today }: CheckingBlockProps) {
  const money = useMoneyText()
  if (checking === null) {
    return (
      <DashCard title={text.checking} tone="dark" className="span-5">
        <SetupHint block="checking" facts={setup}>
          <Empty message={text.noChecking} />
        </SetupHint>
      </DashCard>
    )
  }
  const balance = data.balances.get(checking.id) ?? checking.openingBalanceCents
  const projected = plan.projection?.projectedCents
  const spent = data.budgetMonth.dailySpentCents
  const envelope = plan.budget.envelopeCents
  const left = envelopeRemaining(envelope, spent)
  const daysLeft = daysLeftInMonth(month, today)
  const status = left < 0 ? text.overEnvelope(money(-left)) : text.remaining(money(left))
  const used = envelope > 0 ? spent / envelope : spent > 0 ? 2 : 0

  return (
    <DashCard
      title={checking.bank ? `${text.checking} · ${checking.bank}` : text.checking}
      tone="dark"
      className="span-5 dash-account"
      aside={
        <Link to="/contas" className="dash-link">
          {text.reconcile}
        </Link>
      }
    >
      <p className="dash-account__balance">
        <Money cents={balance} />
      </p>
      <SetupHint block="checking" facts={setup} />
      {projected !== undefined && (
        <Link to={monthLink(month, 'plano')} className="dash-link">
          <span>
            {text.projection}{' '}
            {projected < 0 ? <span className="tone-alert">{text.short(money(-projected))}</span> : <Money cents={projected} />}
          </span>
        </Link>
      )}
      <Sparkline values={runningBalance(balance, data.checkingSinceMonth, month, today)} />
      <div className="dash-envelope__head">
        <span>{text.daily}</span>
        <span className="num">{text.spentOf(money(spent), money(envelope))}</span>
      </div>
      <svg className="dash-envelope__track" data-tone={used > 1 ? 'over' : used > 0.8 ? 'warn' : 'ok'} aria-hidden="true">
        <rect width={`${Math.min(Math.max(used, 0), 1) * 100}%`} height="100%" />
      </svg>
      <p className={`t-caption ${left < 0 ? 'tone-alert' : 'tone-neutral'}`}>
        {daysLeft > 0 ? `${status} · ${text.days(daysLeft)}` : status}
      </p>
      {/* No weekly pace until the household gives Dia a dia an envelope. */}
      {envelope > 0 && (
        <WeekPace weeks={weeklyPace(envelope, data.monthTransactions, month, checking.id)} today={today} />
      )}
    </DashCard>
  )
}

function FlowBlock({ month, data, checking }: { month: Month; data: DashboardData; checking: Account | null }) {
  const [mode, setMode] = useState<SpendingMode>('daily')
  const nameOf = (id: string) => data.categories.find((category) => category.id === id)?.name ?? text.noCategory
  const slices = categorySpending(
    mode,
    {
      month,
      checkingId: checking?.id ?? null,
      monthTransactions: data.monthTransactions,
      statementTransactions: data.statementTransactions,
    },
    neverGroupedIds(data.categories),
  ).map((slice, index) =>
    slice.categoryId === null
      ? {
          key: 'rest',
          cents: slice.cents,
          name: text.otherCategories(slice.grouped.length),
          color: OTHER_CATEGORIES_COLOR,
          grouped: slice.grouped.map((c) => ({ key: c.categoryId, cents: c.cents, name: nameOf(c.categoryId) })),
        }
      : {
          key: slice.categoryId,
          cents: slice.cents,
          name: nameOf(slice.categoryId),
          color: CATEGORY_COLORS[index % CATEGORY_COLORS.length]!,
          grouped: null,
        },
  )
  const total = slices.reduce((sum, slice) => sum + slice.cents, 0)

  return (
    <DashCard title={text.flow} aside={monthLabel(month)} className="span-7">
      <Tabs
        label={text.flowModes}
        tabs={SPENDING_MODES.map((value) => ({ value, label: text.modes[value] }))}
        value={mode}
        onChange={setMode}
      >
        {slices.length === 0 ? (
          <p className="card__empty">{text.nothingSpent}</p>
        ) : (
          <div className="flow">
            <Donut label={text.spent} slices={slices} />
            <ul className="legend" aria-label={text.flow}>
              {slices.map((slice) =>
                slice.grouped ? (
                  <GroupedLegendRow
                    key={slice.key}
                    name={slice.name}
                    cents={slice.cents}
                    color={slice.color}
                    grouped={slice.grouped}
                    total={total}
                  />
                ) : (
                  <li key={slice.key} className="legend__row">
                    <LegendLine {...slice} total={total} />
                  </li>
                ),
              )}
            </ul>
          </div>
        )}
      </Tabs>
    </DashCard>
  )
}

type LegendEntry = { name: string; cents: number; color?: string; total: number }

function LegendLine({ name, cents, color, total }: LegendEntry) {
  return (
    <>
      <span className="swatch" style={{ background: color }} aria-hidden="true" />
      <span className="legend__name t-body">{name}</span>
      <span className="t-caption tone-neutral num">{formatShare(shareOf(cents, total))}</span>
      <Money cents={cents} />
    </>
  )
}

/** The bucket's legend row: a button that lists the categories inside it. Shares are of all spending. */
function GroupedLegendRow({ grouped, ...entry }: LegendEntry & { grouped: { key: string; name: string; cents: number }[] }) {
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  return (
    <li>
      <button
        type="button"
        className="legend__row legend__toggle"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setExpanded(!expanded)}
      >
        <LegendLine {...entry} />
        <span className="tone-neutral" aria-hidden="true">
          {expanded ? '▴' : '▾'}
        </span>
      </button>
      <ul id={listId} className="legend__grouped" aria-label={entry.name} hidden={!expanded}>
        {grouped.map((category) => (
          <li key={category.key} className="legend__row">
            <LegendLine name={category.name} cents={category.cents} total={entry.total} />
          </li>
        ))}
      </ul>
    </li>
  )
}

function PayBlock({ month, bills, setup, today }: { month: Month; bills: Bill[]; setup: SetupFacts | null; today: string }) {
  const money = useMoneyText()
  const total = bills.reduce((sum, bill) => sum + bill.amountCents, 0)
  const anyLate = bills.some((bill) => dueStatus(bill.dueDate, today).kind === 'late')
  return (
    <DashCard
      title={text.toPay}
      className="span-7"
      aside={
        bills.length > 0 && (
          <span className={anyLate ? 'tone-alert' : undefined}>
            <span className="num">{money(total)}</span> · {text.count(bills.length)}
          </span>
        )
      }
    >
      {bills.length === 0 ? (
        <p className="card__empty">{text.nothingToPay}</p>
      ) : (
        <ul className="dash-rows" aria-label={text.toPay}>
          {bills.map((bill) => (
            <BillRow key={bill.key} bill={bill} today={today} />
          ))}
        </ul>
      )}
      <SetupHint block="expenses" facts={setup} />
      <Link to={monthLink(month, 'saidas')} className="dash-link">
        {text.seeMonth}
      </Link>
    </DashCard>
  )
}

function BillRow({ bill, today }: { bill: Bill; today: string }) {
  const status = dueStatus(bill.dueDate, today)
  let caption = text.statement
  if (bill.type === 'item') {
    caption = bill.kind === 'fixed' ? text.fixed : text.other
    if (bill.percent !== null && bill.base !== null) caption += ` · ${percentCaption(bill.percent, bill.base)}`
  }
  return (
    <li className="dash-row dash-row--bill">
      <DueDate date={bill.dueDate} late={status.kind === 'late'} />
      <span className="dash-row__body">
        <span className="dash-row__name t-body">{bill.name}</span>
        <span className="t-caption tone-neutral">{caption}</span>
      </span>
      {status.kind === 'late' && <Badge tone="alert">▲ {text.late}</Badge>}
      {status.kind === 'today' && <Badge tone="estimated">● {text.today}</Badge>}
      {status.kind === 'upcoming' && <Badge tone="estimated">● {text.inDays(status.days)}</Badge>}
      {status.kind === 'none' && <Badge>{text.noDate}</Badge>}
      <Money cents={bill.amountCents} />
    </li>
  )
}

/** Início for a user without a household: nothing to show but where to go (an admin goes to /admin). */
function NoHousehold() {
  const admin = useIsAdmin()
  return (
    <div className="month-screen">
      <h1 className="visually-hidden">{text.title}</h1>
      <p className="t-body">{text.noHousehold}</p>
      {admin && (
        <Link to="/admin" className="dash-link">
          {text.toAdmin}
        </Link>
      )}
    </div>
  )
}

function ReceiveBlock({ month, data, onChanged }: { month: Month; data: DashboardData; onChanged: () => void }) {
  const money = useMoneyText()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { items, business, closed } = data
  const forYou = personalToReceive(items, business.distributedCents)
  const pending = items.filter(
    (item) =>
      item.status === 'pending' &&
      item.amountCents > 0 &&
      (item.kind === 'business_revenue' || item.isOwnerSalary || item.isSalary === true),
  )
  const available = suggestedDistribution(business.balanceCents ?? 0, netProfit(items), business.distributedCents)

  async function distribute(values: Required<DistributionInput>) {
    setBusy(true)
    setError(null)
    try {
      await createDistribution(month, values)
      setOpen(false)
      onChanged()
    } catch (failure) {
      if (failure instanceof NoBusinessAccountError) setError(text.needBusiness)
      else if (failure instanceof NoCheckingAccountError) setError(text.needChecking)
      else if (failure instanceof DistributionTooLargeError) setError(text.tooLarge(money(Math.max(failure.availableCents, 0))))
      else setError(text.saveError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <DashCard
      title={text.toReceive}
      help={<InfoTip title={text.forYou} text={business.hidden ? text.forYouSalaryHelp : text.forYouHelp} />}
      className="span-5"
      aside={
        <span>
          {text.forYou} <Money cents={forYou} />
        </span>
      }
    >
      {pending.length === 0 ? (
        <p className="card__empty">{text.nothingToReceive}</p>
      ) : (
        <ul className="dash-rows" aria-label={text.toReceive}>
          {pending.map((item) => (
            <li key={item.entryId ?? item.recurringItemId ?? item.name} className="dash-row">
              <span className="pj-mark" aria-hidden="true">
                {item.isSalary ? 'PF' : 'PJ'}
              </span>
              <span className="dash-row__body">
                <span className="dash-row__name t-body">{item.name}</span>
                <span className="t-caption tone-neutral">
                  {item.isSalary ? text.clt : item.isOwnerSalary ? text.salary : text.revenue}
                </span>
              </span>
              <Money cents={item.amountCents} />
            </li>
          ))}
        </ul>
      )}
      {business.hidden ? null : business.account === null ? (
        <Empty message={text.noBusiness} />
      ) : (
        <div className="distribute-box">
          <div>
            <p className="t-caption tone-neutral">{text.available}</p>
            <p className="t-title">
              <Money cents={available} />
            </p>
          </div>
          {/* A closed month is read-only; it is reopened from Mês (ADR-040). */}
          {closed ? (
            <Link to={monthLink(month, 'entradas')} className="dash-link">
              {text.seeIncome}
            </Link>
          ) : (
            <Button
              variant="secondary"
              onClick={() => {
                setError(null)
                setOpen(true)
              }}
            >
              {text.distribute}
            </Button>
          )}
        </div>
      )}
      {open && (
        <DistributionSheet
          distribution={null}
          suggestedCents={available}
          busy={busy}
          error={error}
          onSave={(values) => void distribute(values)}
          onDelete={() => {}}
          onClose={() => setOpen(false)}
        />
      )}
    </DashCard>
  )
}

type CardsBlockProps = { month: Month; cards: Card[]; data: DashboardData; setup: SetupFacts | null; today: string }

function CardsBlock({ month, cards, data, setup, today }: CardsBlockProps) {
  const outlooks = cards.map((card) => ({
    card,
    outlook: cardOutlook(
      card,
      data.cardTransactions.filter((t) => t.accountId === card.id),
      month,
      today,
    ),
  }))
  // One scale for every card, so the bars can be compared.
  const max = Math.max(0, ...outlooks.flatMap(({ outlook }) => outlook.next.map((n) => n.totalCents)))
  const committed = outlooks.reduce((sum, { outlook }) => sum + outlook.committedCents, 0)

  return (
    <section className="span-12 dash-cards" aria-labelledby="dash-cards-title">
      <div className="card-tiles__head">
        <h2 id="dash-cards-title" className="t-heading">
          {text.cards}
        </h2>
        <Link to="/contas" className="dash-link">
          {text.allStatements}
        </Link>
      </div>
      {cards.length > 0 && <SetupHint block="cards" facts={setup} />}
      {cards.length === 0 ? (
        <SetupHint block="cards" facts={setup}>
          <div className="dash-card">
            <Empty message={text.noCards} />
          </div>
        </SetupHint>
      ) : (
        <div className="card-tiles">
          {outlooks.map(({ card, outlook }) => (
            <CardTile
              key={card.id}
              card={card}
              outlook={outlook}
              max={max}
              color={`var(--account-${accountColor(card, 'card')})`}
            />
          ))}
          <div className="card-tile card-tile--total">
            <span className="t-label tone-neutral">{text.committed}</span>
            <span className="card-tile__amount">
              <Money cents={committed} />
            </span>
          </div>
        </div>
      )}
    </section>
  )
}

function CardTile({ card, outlook, max, color }: { card: Card; outlook: CardOutlook; max: number; color: string }) {
  const tone = outlook.status === 'paid' ? 'ok' : outlook.status === 'closed' ? 'estimated' : 'neutral'
  return (
    <Link to={`/contas/cartoes/${card.id}`} className="dash-card card-tile">
      <span className="card-tile__head">
        <span className="card-tile__mark" style={{ background: color }} aria-hidden="true" />
        <span className="card-tile__name">{card.name}</span>
        <Badge tone={tone}>
          {outlook.status === 'paid' && '✓ '}
          {text.status[outlook.status]}
        </Badge>
      </span>
      <span>
        <span className="t-caption tone-neutral">{text.currentStatement(shortDate(outlook.dueDate))}</span>
        <br />
        <span className="card-tile__amount">
          <Money cents={outlook.totalCents} />
        </span>
      </span>
      <MiniBars
        label={text.bars(card.name)}
        max={max}
        color={color}
        bars={outlook.next.map((n) => ({ label: monthLabel(n.month).split('/')[0]!, cents: n.totalCents }))}
      />
      <span className="t-caption tone-neutral">{text.barsCaption}</span>
    </Link>
  )
}

type PlanBlockProps = { month: Month; budget: Budget; withData: boolean; suggestion: boolean }

function PlanBlock({ month, budget, withData, suggestion }: PlanBlockProps) {
  if (!withData) {
    return (
      <DashCard title={text.plan} className="span-7">
        <p className="card__empty">{text.noData}</p>
      </DashCard>
    )
  }
  const itemGroups = budget.rows.filter((row) => row.group.kind === 'items').map((row) => row.group.id)
  const color = (group: BudgetGroup) =>
    group.kind === 'items' ? itemGroupColor(itemGroups.indexOf(group.id)) : KIND_COLORS[group.kind]
  return (
    <DashCard title={text.plan} aside={text.planLegend} className="span-7">
      <ul className="plan-list" aria-label={text.plan}>
        {budget.rows.map((row) => (
          <PlanRow key={row.group.id} row={row} color={color(row.group)} />
        ))}
      </ul>
      <SetupHint block="plan" facts={{ planIsSuggestion: suggestion }} month={month} />
      <Link to={monthLink(month, 'plano')} className="dash-link">
        {text.openPlan}
      </Link>
    </DashCard>
  )
}

function PlanRow({ row, color }: { row: BudgetRow; color: string }) {
  const money = useMoneyText()
  const { group, allocatedCents, plannedCents, paidCents } = row
  let note: ReactNode
  if (paidCents > allocatedCents) {
    note = <span className="tone-alert">{text.passed(money(paidCents - allocatedCents))}</span>
  } else if (plannedCents > allocatedCents) {
    note = <span className="tone-estimated">{text.missing(money(plannedCents - allocatedCents))}</span>
  } else if (allocatedCents === 0 && plannedCents === 0) {
    note = <span className="tone-neutral">—</span>
  } else if (group.kind === 'savings' && paidCents < plannedCents) {
    note = <span>{text.toTransfer(money(plannedCents - paidCents))}</span>
  } else {
    // Dia a dia plans its whole allocation, so what is left of it is what was not spent yet.
    const left = group.kind === 'daily' ? allocatedCents - paidCents : row.leftoverCents
    note = <span className="tone-neutral">{text.leftover(money(left))}</span>
  }
  return (
    <li className="plan-row">
      <span className="plan-row__name">
        <span className="t-label">{group.name}</span>
        <span className="t-caption tone-neutral">
          {formatShare(row.share)}
          {row.differsFromDefault && ` ${text.standard(formatValue(group.defaultValue, money))}`}
        </span>
      </span>
      <PlanBar
        paid={paidCents}
        planned={plannedCents}
        allocated={allocatedCents}
        color={color}
        label={text.barLabel(group.name, money(paidCents), money(plannedCents), money(allocatedCents))}
      />
      <span className="plan-row__left num">{note}</span>
    </li>
  )
}

type SavingsBlockProps = { boxes: Account[]; balances: Map<string, number>; setup: SetupFacts | null }

function SavingsBlock({ boxes, balances, setup }: SavingsBlockProps) {
  return (
    <DashCard title={text.savings}>
      {boxes.length === 0 ? (
        <SetupHint block="savings" facts={setup}>
          <Empty message={text.noSavings} />
        </SetupHint>
      ) : (
        <ul className="dashboard-list">
          {boxes.map((box) => {
            const cents = balances.get(box.id) ?? box.openingBalanceCents
            return (
              <li key={box.id}>
                <div className="ledger__line">
                  <span className="t-body">{box.name}</span>
                  <Money cents={cents} />
                </div>
                {box.goalCents !== null && <GoalBar balanceCents={cents} goalCents={box.goalCents} />}
              </li>
            )
          })}
        </ul>
      )}
    </DashCard>
  )
}

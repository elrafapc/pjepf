import { useEffect, useState, type SyntheticEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import BudgetSection from '../components/BudgetSection.tsx'
import CardSection from '../components/CardSection.tsx'
import ExpenseSection from '../components/ExpenseSection.tsx'
import IncomeSection from '../components/IncomeSection.tsx'
import MonthClose from '../components/MonthClose.tsx'
import { tabContext, type PlanAccounts } from '../components/moneyContext.ts'
import { listAccounts } from '../data/accounts.ts'
import { getHouseholdStartMonth } from '../data/dashboard.ts'
import { getCurrentHousehold, type Household } from '../data/household.ts'
import { isMonthClosed, reopenMonth } from '../data/monthClose.ts'
import { getMonth } from '../data/monthEntries.ts'
import { getBusinessMonth, type BusinessMonth } from '../data/profitDistribution.ts'
import { localDate } from '../data/transactions.ts'
import { hasMonthData } from '../domain/dashboard.ts'
import { currentMonth, isMonth, monthLabel, type Month as MonthValue } from '../domain/month.ts'
import type { MonthItem } from '../domain/recurrence.ts'
import { AccentCaption } from '../ui/AccentCaption.tsx'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { MonthPicker } from '../ui/MonthPicker.tsx'
import { Tabs } from '../ui/Tabs.tsx'

type Tab = 'entradas' | 'saidas' | 'cartoes' | 'plano'

const TABS: { value: Tab; label: string }[] = [
  { value: 'entradas', label: 'Entradas' },
  { value: 'saidas', label: 'Saídas' },
  { value: 'cartoes', label: 'Cartões' },
  { value: 'plano', label: 'Plano' },
]

const text = {
  title: (label: string) => `Mês de ${label}`,
  tabs: 'Seções do mês',
  loading: 'Carregando…',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  loadError: 'Não foi possível carregar o mês.',
  retry: 'Tentar de novo',
  lockedTitle: 'Mês fechado',
  locked: 'Mês fechado. Reabra para editar.',
  reopen: 'Reabrir mês',
  reopenError: 'Não foi possível reabrir o mês. Tente novamente.',
  cancel: 'Cancelar',
  noData: 'Sem dados neste mês',
}

/** Anything the user taps to change something; plain text and links pass through. */
const EDIT_CONTROLS = 'button, input, select, textarea, [role="checkbox"], [role="button"], [role="switch"]'

/** URL segment "2026-12" ↔ month "2026-12-01". */
function monthPath(month: MonthValue): string {
  return `/mes/${month.slice(0, 7)}`
}

/** "?aba=saidas" opens that tab (links from the account statement, T11a). */
function tabFromParam(param: string | null): Tab {
  return TABS.find((tab) => tab.value === param)?.value ?? 'entradas'
}

function monthFromParam(param: string | undefined): MonthValue {
  const month = `${param ?? ''}-01`
  return isMonth(month) ? month : currentMonth()
}

type Loaded = {
  month: MonthValue
  items: MonthItem[] | null
  business: BusinessMonth | null
  closed: boolean
  accounts: PlanAccounts
  startMonth: MonthValue | null
}

export default function Month() {
  const month = monthFromParam(useParams().month)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [tab, setTab] = useState<Tab>(() => tabFromParam(searchParams.get('aba')))
  // undefined = loading; null = the user belongs to no household
  const [household, setHousehold] = useState<Household | null | undefined>(undefined)
  const [householdFailed, setHouseholdFailed] = useState(false)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [version, setVersion] = useState(0)
  const [householdAttempt, setHouseholdAttempt] = useState(0)
  // The notice shown when something is tapped in a closed month.
  const [blocked, setBlocked] = useState(false)
  const [reopening, setReopening] = useState(false)
  const [reopenFailed, setReopenFailed] = useState(false)

  useEffect(() => {
    let active = true
    getCurrentHousehold().then(
      (value) => active && setHousehold(value),
      () => active && setHouseholdFailed(true),
    )
    return () => {
      active = false
    }
  }, [householdAttempt])

  useEffect(() => {
    let active = true
    Promise.all([
      getMonth(month),
      getBusinessMonth(month),
      isMonthClosed(month),
      listAccounts(),
      getHouseholdStartMonth(),
    ]).then(
      ([items, business, closed, list, startMonth]) => {
        const accounts = {
          business: list.find((account) => account.type === 'business'),
          checking: list.find((account) => account.type === 'checking'),
        }
        if (active) setLoaded({ month, items, business, closed, accounts, startMonth })
      },
      () => active && setLoaded({ month, items: null, business: null, closed: false, accounts: {}, startMonth: null }),
    )
    return () => {
      active = false
    }
  }, [month, version])

  const reload = () => setVersion((value) => value + 1)
  const retry = () => {
    if (householdFailed) {
      setHouseholdFailed(false)
      setHouseholdAttempt((value) => value + 1)
    }
    reload()
  }
  const ready = loaded?.month === month ? loaded : null
  const closed = ready?.closed ?? false
  const accounts = ready?.accounts ?? {}
  const tabs = TABS.map((option) => ({ ...option, accent: tabContext(option.value, accounts).accent }))
  const context = tabContext(tab, accounts)

  /** A closed month blocks every change (ADR-040): the tap only shows the notice. */
  function guardEdits(event: SyntheticEvent) {
    if (!closed || !(event.target instanceof Element)) return
    // Sheets are portals: their events pass here but they are outside the tab's DOM, and only a
    // control that got through can have opened one.
    if (!event.currentTarget.contains(event.target)) return
    const control = event.target.closest(EDIT_CONTROLS)
    if (!control || control.closest('[data-closed-exempt]')) return
    event.preventDefault()
    event.stopPropagation()
    setReopenFailed(false)
    setBlocked(true)
  }

  async function reopen(householdId: string) {
    setReopening(true)
    setReopenFailed(false)
    try {
      await reopenMonth(householdId, month)
      setBlocked(false)
      reload()
    } catch {
      setReopenFailed(true)
    } finally {
      setReopening(false)
    }
  }

  let content
  if (householdFailed || ready?.items === null) {
    content = (
      <div role="alert" className="month-screen">
        <p className="t-body">{text.loadError}</p>
        <Button variant="secondary" onClick={retry}>
          {text.retry}
        </Button>
      </div>
    )
  } else if (household === null) {
    content = <p className="t-body">{text.noHousehold}</p>
  } else if (household === undefined || !ready?.items) {
    content = <p className="t-body tone-neutral">{text.loading}</p>
  } else if (tab === 'entradas') {
    content = (
      <IncomeSection
        month={month}
        householdId={household.id}
        items={ready.items}
        business={ready.business ?? undefined}
        accounts={accounts}
        onChanged={reload}
      />
    )
  } else if (tab === 'saidas') {
    content = (
      <ExpenseSection month={month} householdId={household.id} items={ready.items} accounts={accounts} onChanged={reload} />
    )
  } else if (tab === 'cartoes') {
    content = <CardSection month={month} onChanged={reload} />
  } else if (!hasMonthData(month, ready.startMonth, localDate())) {
    // Before the first month there is no plan to compute (ADR-045).
    content = (
      <Card>
        <p className="card__empty">{text.noData}</p>
      </Card>
    )
  } else {
    content = (
      <BudgetSection
        month={month}
        householdId={household.id}
        items={ready.items}
        profitDistributedCents={ready.business?.distributedCents ?? 0}
      />
    )
  }

  return (
    <div className="month-screen">
      <h1 className="visually-hidden">{text.title(monthLabel(month))}</h1>
      <div className="month-heading">
        <MonthPicker month={month} onChange={(value) => navigate(monthPath(value))} />
        {household && ready?.items && (
          <MonthClose
            key={month}
            month={month}
            householdId={household.id}
            items={ready.items}
            profitDistributedCents={ready.business?.distributedCents ?? 0}
            closed={closed}
            onChanged={reload}
            onShowItems={() => setTab('saidas')}
          />
        )}
      </div>
      <Tabs label={text.tabs} tabs={tabs} value={tab} onChange={setTab}>
        {household && ready?.items && <AccentCaption {...context} sticky />}
        <div onClickCapture={guardEdits} onChangeCapture={guardEdits}>
          {content}
        </div>
      </Tabs>
      <BottomSheet
        open={blocked}
        title={text.lockedTitle}
        onClose={() => setBlocked(false)}
        action={
          <Button variant="ghost" onClick={() => setBlocked(false)}>
            {text.cancel}
          </Button>
        }
      >
        <div className="item-form">
          <p className="t-body">{text.locked}</p>
          {reopenFailed && (
            <p className="field__error" role="alert">
              {text.reopenError}
            </p>
          )}
          <Button block disabled={reopening} onClick={() => household && void reopen(household.id)}>
            {text.reopen}
          </Button>
        </div>
      </BottomSheet>
    </div>
  )
}

import { useEffect, useState, type SyntheticEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import BudgetSection from '../components/BudgetSection.tsx'
import CardSection from '../components/CardSection.tsx'
import ExpenseSection from '../components/ExpenseSection.tsx'
import IncomeSection from '../components/IncomeSection.tsx'
import { getCurrentHousehold, type Household } from '../data/household.ts'
import { isMonthClosed } from '../data/monthClose.ts'
import { getMonth } from '../data/monthEntries.ts'
import { getBusinessMonth, type BusinessMonth } from '../data/profitDistribution.ts'
import { currentMonth, isMonth, monthLabel, type Month as MonthValue } from '../domain/month.ts'
import type { MonthItem } from '../domain/recurrence.ts'
import { Badge } from '../ui/Badge.tsx'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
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
  closed: 'Fechado',
  confirmTitle: 'Este mês está fechado',
  confirmBody: 'Editar agora muda um mês que você já fechou. Quer continuar?',
  confirmYes: 'Editar mesmo assim',
  confirmNo: 'Cancelar',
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

type Loaded = { month: MonthValue; items: MonthItem[] | null; business: BusinessMonth | null; closed: boolean }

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
  // The month the user agreed to edit although it is closed; a new month asks again.
  const [confirmedMonth, setConfirmedMonth] = useState<MonthValue | null>(null)
  const [confirming, setConfirming] = useState(false)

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
    Promise.all([getMonth(month), getBusinessMonth(month), isMonthClosed(month)]).then(
      ([items, business, closed]) => active && setLoaded({ month, items, business, closed }),
      () => active && setLoaded({ month, items: null, business: null, closed: false }),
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
  const guarded = closed && confirmedMonth !== month

  /** A closed month asks before the first change (T15); the tap is not replayed after "Editar mesmo assim". */
  function guardEdits(event: SyntheticEvent) {
    if (!guarded || !(event.target instanceof Element)) return
    const control = event.target.closest(EDIT_CONTROLS)
    if (!control || control.closest('[data-closed-exempt]')) return
    event.preventDefault()
    event.stopPropagation()
    setConfirming(true)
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
        onChanged={reload}
      />
    )
  } else if (tab === 'saidas') {
    content = <ExpenseSection month={month} householdId={household.id} items={ready.items} onChanged={reload} />
  } else if (tab === 'cartoes') {
    content = <CardSection month={month} />
  } else {
    content = (
      <BudgetSection
        month={month}
        householdId={household.id}
        items={ready.items}
        profitDistributedCents={ready.business?.distributedCents ?? 0}
        closed={ready.closed}
        onChanged={reload}
        onShowItems={() => setTab('saidas')}
      />
    )
  }

  return (
    <div className="month-screen">
      <h1 className="visually-hidden">{text.title(monthLabel(month))}</h1>
      <div className="month-heading">
        <MonthPicker month={month} onChange={(value) => navigate(monthPath(value))} />
        {closed && <Badge tone="neutral">{text.closed}</Badge>}
      </div>
      <Tabs label={text.tabs} tabs={TABS} value={tab} onChange={setTab}>
        <div onClickCapture={guardEdits} onChangeCapture={guardEdits}>
          {content}
        </div>
      </Tabs>
      <BottomSheet open={confirming} title={text.confirmTitle} onClose={() => setConfirming(false)}>
        <div className="item-form">
          <p className="t-body">{text.confirmBody}</p>
          <Button
            onClick={() => {
              setConfirmedMonth(month)
              setConfirming(false)
            }}
          >
            {text.confirmYes}
          </Button>
          <Button variant="secondary" onClick={() => setConfirming(false)}>
            {text.confirmNo}
          </Button>
        </div>
      </BottomSheet>
    </div>
  )
}

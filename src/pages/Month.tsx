import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import BudgetSection from '../components/BudgetSection.tsx'
import CardSection from '../components/CardSection.tsx'
import ExpenseSection from '../components/ExpenseSection.tsx'
import IncomeSection from '../components/IncomeSection.tsx'
import { getCurrentHousehold, type Household } from '../data/household.ts'
import { getMonth } from '../data/monthEntries.ts'
import { getProfitDistribution, type ProfitDistribution } from '../data/profitDistribution.ts'
import { currentMonth, isMonth, monthLabel, type Month as MonthValue } from '../domain/month.ts'
import type { MonthItem } from '../domain/recurrence.ts'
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
}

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

type Loaded = { month: MonthValue; items: MonthItem[] | null; profit: ProfitDistribution | null }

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
    Promise.all([getMonth(month), getProfitDistribution(month)]).then(
      ([items, profit]) => active && setLoaded({ month, items, profit }),
      () => active && setLoaded({ month, items: null, profit: null }),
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
        profit={ready.profit}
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
        envelopeCents={household.envelopeCents}
        items={ready.items}
        profit={ready.profit}
      />
    )
  }

  return (
    <div className="month-screen">
      <h1 className="visually-hidden">{text.title(monthLabel(month))}</h1>
      <MonthPicker month={month} onChange={(value) => navigate(monthPath(value))} />
      <Tabs label={text.tabs} tabs={TABS} value={tab} onChange={setTab}>
        {content}
      </Tabs>
    </div>
  )
}

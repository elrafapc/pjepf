import { useEffect, useState, type CSSProperties } from 'react'
import { Link, useParams } from 'react-router-dom'
import IncomeSection from '../components/IncomeSection.tsx'
import { getCurrentHousehold, type Household } from '../data/household.ts'
import { getMonth } from '../data/monthEntries.ts'
import { addMonths, currentMonth, isMonth, monthLabel, type Month as MonthValue } from '../domain/month.ts'
import type { MonthItem } from '../domain/recurrence.ts'

const text = {
  home: 'Início',
  previous: 'Mês anterior',
  next: 'Próximo mês',
  loading: 'Carregando…',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  loadError: 'Não foi possível carregar o mês.',
  retry: 'Tentar de novo',
}

const navLink: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: 44,
  minWidth: 44,
  padding: '0 8px',
  fontSize: 16,
}

/** URL segment "2026-12" ↔ month "2026-12-01". */
function monthPath(month: MonthValue): string {
  return `/mes/${month.slice(0, 7)}`
}

function monthFromParam(param: string | undefined): MonthValue {
  const month = `${param ?? ''}-01`
  return isMonth(month) ? month : currentMonth()
}

type Loaded = { month: MonthValue; items: MonthItem[] | null }

export default function Month() {
  const month = monthFromParam(useParams().month)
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
    getMonth(month).then(
      (items) => active && setLoaded({ month, items }),
      () => active && setLoaded({ month, items: null }),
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

  let body
  if (householdFailed || ready?.items === null) {
    body = (
      <div role="alert">
        <p>{text.loadError}</p>
        <button type="button" style={navLink} onClick={retry}>
          {text.retry}
        </button>
      </div>
    )
  } else if (household === null) {
    body = <p>{text.noHousehold}</p>
  } else if (household === undefined || !ready?.items) {
    body = <p>{text.loading}</p>
  } else {
    body = <IncomeSection month={month} householdId={household.id} items={ready.items} onChanged={reload} />
  }

  return (
    <div>
      <Link to="/" style={navLink}>
        {text.home}
      </Link>
      <nav aria-label="Navegação entre meses" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Link to={monthPath(addMonths(month, -1))} aria-label={text.previous} style={navLink}>
          ‹
        </Link>
        <h1 style={{ margin: 0, fontSize: 24 }}>{monthLabel(month)}</h1>
        <Link to={monthPath(addMonths(month, 1))} aria-label={text.next} style={navLink}>
          ›
        </Link>
      </nav>
      {body}
    </div>
  )
}

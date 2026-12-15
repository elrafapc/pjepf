// Relatórios (T18 builds Ano; the other tabs come with T19 and T22).

import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { YearReport, YearSkeleton } from '../components/YearReport.tsx'
import { getCurrentHousehold } from '../data/household.ts'
import { localDate } from '../data/transactions.ts'
import { getYear } from '../data/year.ts'
import type { YearReport as Report } from '../domain/year.ts'
import { Button } from '../ui/Button.tsx'
import { YearPicker } from '../ui/YearPicker.tsx'

const text = {
  title: 'Relatórios',
  loadError: 'Não foi possível carregar o ano.',
  retry: 'Tentar de novo',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
}

function yearFromParam(param: string | null): number {
  const year = Number(param)
  return Number.isInteger(year) && year >= 1000 && year <= 9999 ? year : Number(localDate().slice(0, 4))
}

type Loaded = { year: number; report: Report | null; noHousehold?: boolean }

export default function Reports() {
  // The year lives in the URL, so it survives the remount after a "+ Gasto".
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = yearFromParam(searchParams.get('ano'))
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [attempt, setAttempt] = useState(0)
  // Kept across loads, so the arrows do not flicker to disabled while another year loads.
  const [years, setYears] = useState<Report['years'] | null>(null)

  useEffect(() => {
    let active = true
    getCurrentHousehold()
      .then((household) => (household ? getYear(requested) : null))
      .then(
        (report) => {
          if (!active) return
          if (report) setYears(report.years)
          setLoaded(report ? { year: requested, report } : { year: requested, report: null, noHousehold: true })
        },
        () => active && setLoaded({ year: requested, report: null }),
      )
    return () => {
      active = false
    }
  }, [requested, attempt])

  const current = loaded?.year === requested ? loaded : null

  // A year before the household started (typed in the address) goes to the first one.
  useEffect(() => {
    if (!years) return
    const clamped = Math.min(Math.max(requested, years.first), years.last)
    if (clamped !== requested) setSearchParams({ ano: String(clamped) }, { replace: true })
  }, [years, requested, setSearchParams])

  if (current?.noHousehold) return <p className="t-body tone-neutral">{text.noHousehold}</p>

  return (
    <div className="reports">
      <h1 className="t-title">{text.title}</h1>
      <YearPicker
        year={requested}
        first={years?.first ?? requested}
        last={years?.last ?? requested}
        onChange={(year) => setSearchParams({ ano: String(year) })}
      />
      {current === null ? (
        <YearSkeleton />
      ) : current.report === null ? (
        <div role="alert" className="year-stack">
          <p className="t-body">{text.loadError}</p>
          <Button variant="secondary" onClick={() => setAttempt(attempt + 1)}>
            {text.retry}
          </Button>
        </div>
      ) : (
        <YearReport report={current.report} />
      )}
    </div>
  )
}

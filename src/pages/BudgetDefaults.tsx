// Mais › Planejamento padrão (SCREENS.md §6, T14): the household's default budget percentages,
// used by every month without "% próprios" (ADR-010). Must add up to 100%.

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BudgetPercentagesForm } from '../components/BudgetPercentagesForm.tsx'
import { getDefaultPercentages, saveDefaultPercentages } from '../data/budget.ts'
import { getCurrentHousehold, type Household } from '../data/household.ts'
import type { Percentages } from '../domain/budget.ts'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { ChevronLeftIcon } from '../ui/icons.tsx'

const text = {
  title: 'Planejamento padrão',
  back: 'Mais',
  loading: 'Carregando…',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  loadError: 'Não foi possível carregar o planejamento.',
  retry: 'Tentar de novo',
  intro: 'Quanto da renda pessoal vai para cada grupo. Vale para os meses sem % próprios.',
  form: 'Percentuais padrão',
  saved: 'Planejamento salvo.',
  saveError: 'Não foi possível salvar. Tente novamente.',
}

type Loaded = { household: Household | null; percentages: Percentages }

export default function BudgetDefaults() {
  // undefined = loading; null = failed
  const [loaded, setLoaded] = useState<Loaded | null | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<'saved' | 'error' | null>(null)

  useEffect(() => {
    let active = true
    Promise.all([getCurrentHousehold(), getDefaultPercentages()]).then(
      ([household, resolved]) => active && setLoaded({ household, percentages: resolved.percentages }),
      () => active && setLoaded(null),
    )
    return () => {
      active = false
    }
  }, [attempt])

  async function save(household: Household, percentages: Percentages) {
    if (busy) return
    setBusy(true)
    setStatus(null)
    try {
      await saveDefaultPercentages(household.id, percentages)
      setStatus('saved')
    } catch {
      setStatus('error')
    } finally {
      setBusy(false)
    }
  }

  let body
  if (loaded === undefined) {
    body = <p className="t-body tone-neutral">{text.loading}</p>
  } else if (loaded === null) {
    body = (
      <div role="alert" className="month-screen">
        <p className="t-body">{text.loadError}</p>
        <Button
          variant="secondary"
          onClick={() => {
            setLoaded(undefined)
            setAttempt((value) => value + 1)
          }}
        >
          {text.retry}
        </Button>
      </div>
    )
  } else if (loaded.household === null) {
    body = <p className="t-body">{text.noHousehold}</p>
  } else {
    const household = loaded.household
    body = (
      <Card>
        <p className="t-body tone-neutral">{text.intro}</p>
        <BudgetPercentagesForm
          label={text.form}
          initial={loaded.percentages}
          busy={busy}
          error={status === 'error' ? text.saveError : null}
          onSave={(percentages) => void save(household, percentages)}
        >
          {status === 'saved' && (
            <p className="t-caption tone-neutral" role="status">
              {text.saved}
            </p>
          )}
        </BudgetPercentagesForm>
      </Card>
    )
  }

  return (
    <div className="month-screen">
      <Link to="/mais" className="back-link">
        <ChevronLeftIcon size={20} />
        {text.back}
      </Link>
      <h1 className="t-title">{text.title}</h1>
      {body}
    </div>
  )
}

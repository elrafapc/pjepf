// Mais › Configurações do lar (SCREENS.md §6): the household's default daily envelope. The
// built-in tithe and its base setting are gone (ADR-026); a tithe is an item in Mês → Saídas.

import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { getCurrentHousehold, updateEnvelope, type Household } from '../data/household.ts'
import { AmountInput } from '../ui/AmountInput.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { ChevronLeftIcon } from '../ui/icons.tsx'

const text = {
  title: 'Configurações do lar',
  back: 'Mais',
  loading: 'Carregando…',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  loadError: 'Não foi possível carregar as configurações.',
  retry: 'Tentar de novo',
  envelope: 'Dia a dia',
  envelopeAmount: 'Envelope do mês',
  envelopeHelp: 'Quanto vocês planejam gastar no dia a dia por mês. Vale para os meses sem envelope próprio.',
  save: 'Salvar',
  saved: 'Envelope salvo.',
  saveError: 'Não foi possível salvar. Tente novamente.',
}

export default function HouseholdSettings() {
  // undefined = loading; null = no household; false = failed
  const [household, setHousehold] = useState<Household | null | undefined | false>(undefined)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    getCurrentHousehold().then(
      (value) => active && setHousehold(value),
      () => active && setHousehold(false),
    )
    return () => {
      active = false
    }
  }, [attempt])

  let body
  if (household === undefined) {
    body = <p className="t-body tone-neutral">{text.loading}</p>
  } else if (household === false) {
    body = (
      <div role="alert" className="month-screen">
        <p className="t-body">{text.loadError}</p>
        <Button
          variant="secondary"
          onClick={() => {
            setHousehold(undefined)
            setAttempt((value) => value + 1)
          }}
        >
          {text.retry}
        </Button>
      </div>
    )
  } else if (household === null) {
    body = <p className="t-body">{text.noHousehold}</p>
  } else {
    body = <EnvelopeForm household={household} onSaved={setHousehold} />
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

function EnvelopeForm({ household, onSaved }: { household: Household; onSaved: (household: Household) => void }) {
  const [envelope, setEnvelope] = useState(household.envelopeCents)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<'saved' | 'error' | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setStatus(null)
    try {
      onSaved(await updateEnvelope(household.id, envelope))
      setStatus('saved')
    } catch {
      setStatus('error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title={text.envelope}>
      <form className="item-form" aria-label={text.envelope} noValidate onSubmit={handleSubmit}>
        <AmountInput label={text.envelopeAmount} value={envelope} onChange={setEnvelope} />
        <p className="field__help">{text.envelopeHelp}</p>
        {status === 'error' && (
          <p className="field__error" role="alert">
            {text.saveError}
          </p>
        )}
        {status === 'saved' && (
          <p className="t-caption tone-neutral" role="status">
            {text.saved}
          </p>
        )}
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
      </form>
    </Card>
  )
}

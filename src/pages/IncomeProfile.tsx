// Mais › Perfil de renda (T16g, ADR-051): how the household earns. A profile with a CNPJ gets a
// Conta PJ when it has none; going back to salary only hides the CNPJ parts, after saying so, and
// deletes nothing.

import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useOnboarding } from '../components/useOnboarding.ts'
import { getCurrentHousehold, type Household } from '../data/household.ts'
import { getIncomeProfile, saveIncomeProfile } from '../data/profile.ts'
import { INCOME_PROFILES, type IncomeProfile as Profile } from '../domain/onboarding.ts'
import { hidesBusinessOnSwitch } from '../domain/profile.ts'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'

const text = {
  title: 'Perfil de renda',
  intro: 'Como você recebe? Isso decide se o app mostra a parte da empresa.',
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar o perfil.',
  retry: 'Tentar de novo',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  profiles: {
    clt: { label: 'Salário (CLT)', help: 'Você recebe um salário na sua conta. A parte da empresa fica escondida.' },
    cnpj: { label: 'Empresa (CNPJ)', help: 'Você fatura por uma empresa e tira o seu dinheiro dela.' },
    both: { label: 'Os dois', help: 'Você tem salário e também uma empresa.' },
  } satisfies Record<Profile, { label: string; help: string }>,
  save: 'Salvar',
  saved: '✓ Perfil salvo.',
  savedWithAccount: '✓ Perfil salvo. A Conta PJ foi criada com saldo R$ 0,00: informe o saldo em Contas.',
  saveError: 'Não foi possível salvar. Tente novamente.',
  confirmTitle: 'Esconder a parte da empresa?',
  confirmCrumb: 'Confirmar',
  confirm: [
    'A Conta PJ, as receitas e os custos do CNPJ, o pró-labore e as distribuições deixam de aparecer e de entrar no plano.',
    'Nada é apagado. Se você voltar para Empresa (CNPJ) ou Os dois, tudo reaparece.',
    'Os meses em que já entrou ou saiu dinheiro da Conta PJ continuam mostrando a empresa.',
  ],
  confirmSave: 'Esconder e salvar',
  cancel: 'Cancelar',
  buildPlan: 'Montar meu plano',
}

type Loaded = { household: Household | null; profile: Profile | null }

export default function IncomeProfile() {
  const labelId = useId()
  const onboarding = useOnboarding()
  // undefined = loading; null = failed
  const [loaded, setLoaded] = useState<Loaded | null | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [picked, setPicked] = useState<Profile | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    Promise.all([getCurrentHousehold(), getIncomeProfile()]).then(
      ([household, profile]) => active && setLoaded({ household, profile }),
      () => active && setLoaded(null),
    )
    return () => {
      active = false
    }
  }, [attempt])

  const selected = picked ?? loaded?.profile ?? null
  const changed = selected !== null && selected !== loaded?.profile

  async function save(household: Household, profile: Profile) {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const { createdBusinessAccount } = await saveIncomeProfile(household.id, profile)
      setLoaded({ household, profile })
      setPicked(null)
      setMessage(createdBusinessAccount ? text.savedWithAccount : text.saved)
    } catch {
      setError(text.saveError)
    } finally {
      setConfirming(false)
      setBusy(false)
    }
  }

  let body
  if (loaded === null) {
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
  } else if (loaded === undefined) {
    body = <p className="t-body tone-neutral">{text.loading}</p>
  } else if (loaded.household === null) {
    body = <p className="t-body">{text.noHousehold}</p>
  } else {
    const household = loaded.household
    body = (
      <>
        <p id={labelId} className="t-body">
          {text.intro}
        </p>
        <div role="radiogroup" aria-labelledby={labelId} className="welcome__choices">
          {INCOME_PROFILES.map((profile) => (
            <button
              key={profile}
              type="button"
              role="radio"
              aria-checked={selected === profile}
              className="welcome__choice"
              onClick={() => {
                setMessage(null)
                setPicked(profile)
              }}
            >
              <span className="t-heading">{text.profiles[profile].label}</span>
              <span className="t-caption tone-neutral">{text.profiles[profile].help}</span>
            </button>
          ))}
        </div>
        <p role="status" className="t-body">
          {message}
        </p>
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <Button
          block
          disabled={!changed || busy}
          onClick={() => {
            if (!selected) return
            if (hidesBusinessOnSwitch(loaded.profile, selected)) setConfirming(true)
            else void save(household, selected)
          }}
        >
          {text.save}
        </Button>
        <BottomSheet
          open={confirming}
          title={text.confirmTitle}
          crumb={text.confirmCrumb}
          onClose={() => setConfirming(false)}
          action={
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              {text.cancel}
            </Button>
          }
        >
          <div className="item-form">
            {text.confirm.map((line) => (
              <p key={line} className="t-body">
                {line}
              </p>
            ))}
            <Button block disabled={busy} onClick={() => selected && void save(household, selected)}>
              {text.confirmSave}
            </Button>
          </div>
        </BottomSheet>
      </>
    )
  }

  return (
    <div className="month-screen">
      <h1 className="t-title">{text.title}</h1>
      {body}
      {/* The way back to the onboarding when its item in "Pendências" was hidden. */}
      {onboarding?.skipped && (
        <Link to="/boas-vindas" className="dash-link">
          {text.buildPlan}
        </Link>
      )}
    </div>
  )
}

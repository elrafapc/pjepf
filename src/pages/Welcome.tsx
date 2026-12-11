// Onboarding, /boas-vindas (SCREENS.md §0b, ADR-050): six short questions that end in a plan.
// Outside the AppShell. Every step can be skipped ("Pular" = the suggestion, like "Não sei");
// skipping the income ends without a plan. "Começar" saves everything in one call.

import { useEffect, useId, useState, type ReactNode } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import type { AuthUser } from '../data/auth.ts'
import { finishOnboarding, getOnboardingStatus, skipOnboarding } from '../data/onboarding.ts'
import { originFrom, trailFor } from '../domain/breadcrumbs.ts'
import { hundredthNumber, shareHundredths } from '../domain/budget.ts'
import { currentMonth } from '../domain/month.ts'
import {
  canBuildPlan,
  canStart,
  incomeFor,
  NO_ANSWERS,
  personalIncomeOf,
  planFromAmounts,
  ruleCheck,
  suggestedDaily,
  suggestedFixed,
  suggestedWithdrawal,
  suggestPlan,
  type IncomeAnswers,
  type IncomeProfile,
  type OnboardingPlan,
  type OnboardingStatus,
  type PlanAmounts,
  type SpendingAnswers,
} from '../domain/onboarding.ts'
import { parsePercent, percentOf } from '../domain/percent.ts'
import { AmountInput } from '../ui/AmountInput.tsx'
import { Breadcrumb } from '../ui/Breadcrumb.tsx'
import { Button } from '../ui/Button.tsx'
import { Field } from '../ui/Field.tsx'
import { Money } from '../ui/Money.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'

export const RULE_LINK =
  'https://www.infomoney.com.br/minhas-financas/regra-50-30-20-conheca-um-metodo-para-organizar-suas-financas/'

const STEPS = 6

const text = {
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar. Tente de novo.',
  retry: 'Tentar de novo',
  saveError: 'Não foi possível salvar. Tente de novo.',
  progress: (step: number) => `Passo ${step} de ${STEPS}`,
  back: 'Voltar',
  skip: 'Pular',
  next: 'Continuar',
  dontKnow: 'Não sei',
  later: 'Fazer depois',
  laterHelp: 'Você pode montar o plano depois, pelo sino de pendências.',
  saving: 'Salvando…',

  nameTitle: 'Como quer ser chamado?',
  nameIntro: 'Vamos montar o seu plano em poucos passos. Leva uns 2 minutos.',
  name: 'Seu nome',

  profileTitle: 'Como você recebe?',
  profiles: {
    clt: { label: 'Salário (CLT)', help: 'Você recebe um salário na sua conta.' },
    cnpj: { label: 'Empresa (CNPJ)', help: 'Você fatura por uma empresa e tira o seu dinheiro dela.' },
    both: { label: 'Os dois', help: 'Você tem salário e também uma empresa.' },
  } satisfies Record<IncomeProfile, { label: string; help: string }>,

  incomeTitle: 'Quanto você recebe?',
  incomeIntro: 'Use a média de um mês comum. Dá para mudar depois.',
  salary: 'Salário líquido por mês',
  revenue: 'Faturamento médio do CNPJ por mês',
  costs: 'Custos e impostos do CNPJ por mês (opcional)',
  costsHelp: 'Impostos, contador, sistemas. Se não souber, deixe em branco.',
  withdrawal: 'Quanto você tira para você por mês',
  withdrawalHelp: 'Vira o seu pró-labore, que sai da Conta PJ para a conta corrente.',
  personalIncome: 'Sua renda pessoal',
  incomeCaption: {
    clt: 'O seu salário.',
    cnpj: 'Faturamento − custos do CNPJ: tudo o que sobra na empresa é seu.',
    both: 'Salário + faturamento − custos do CNPJ.',
  } satisfies Record<IncomeProfile, string>,

  fixedTitle: 'Quanto vai para gastos fixos?',
  fixedIntro: 'Contas que se repetem todo mês: aluguel ou financiamento, condomínio, luz, água, internet, celular, escola, plano de saúde, assinaturas.',
  fixed: 'Gastos fixos por mês (média)',
  fixedSuggestion: (amount: string) => `Se não souber, usamos 50% da sua renda: ${amount}.`,

  variableTitle: 'E os gastos do dia a dia?',
  variableIntro: 'Mercado, padaria, restaurante, farmácia, transporte e lazer.',
  daily: 'Dia a dia por mês (média)',
  dailyHelp: 'O que você paga no débito ou Pix.',
  cards: 'Quanto vai para a fatura do cartão, em média? (opcional)',
  variableSuggestion: (amount: string) => `Se não souber, usamos 30% da sua renda no Dia a dia: ${amount}.`,

  savingsTitle: 'Quanto você quer guardar?',
  savingsIntro: 'Por mês, numa caixinha.',
  savingsUnit: 'Informar em',
  amount: 'R$',
  percent: '%',
  savingsAmount: 'Valor por mês',
  savingsPercent: 'Percentual da renda',
  savingsPercentHelp: 'Ex.: 20 ou 12,5.',
  savingsPercentError: 'Informe um percentual entre 0,01 e 100.',
  savingsSuggestion: (amount: string) => `Se não souber, usamos 20% da renda, ou o que sobrar se for menos: ${amount}.`,

  planTitle: 'Seu plano',
  planIntro: (income: string) => `Para uma renda pessoal de ${income} por mês.`,
  groups: { fixed: 'Fixos', cards: 'Cartões', daily: 'Dia a dia', savings: 'Poupança', other: 'Outros' } satisfies Record<keyof PlanAmounts, string>,
  remainder: (amount: string) => `O que sobra vai para Outros (${amount}), para o plano fechar na sua renda.`,
  over: (amount: string) => `▲ O plano passa da sua renda em ${amount}. Ajuste os valores.`,
  rule: 'Regra 50-30-20',
  ruleIntro: 'Uma referência: 50% para fixos, 30% para o dia a dia e cartões, 20% para guardar.',
  ruleRows: {
    fixed: 'Fixos',
    variable: 'Dia a dia + Cartões',
    savings: 'Poupança',
  },
  ruleLine: (yours: string, rule: string) => `você ${yours}% · regra ${rule}%`,
  fixedOver: '● Seus fixos passam de 50% da renda.',
  savingsUnder: '● Você está guardando menos de 20% da renda.',
  ruleLink: 'Entenda a regra 50-30-20',
  newTab: '(abre em nova aba)',
  adjust: 'Ajustar',
  doneAdjusting: 'Pronto',
  start: 'Começar',
}

type Step = 0 | 1 | 2 | 3 | 4 | 5 | 'plan'

const PROFILES: IncomeProfile[] = ['clt', 'cnpj', 'both']
const EDITABLE: (keyof Omit<PlanAmounts, 'other'>)[] = ['fixed', 'cards', 'daily', 'savings']

export default function Welcome({ user }: { user: AuthUser }) {
  // undefined = loading; null = failed
  const [status, setStatus] = useState<OnboardingStatus | null | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [noHousehold, setNoHousehold] = useState(false)
  const location = useLocation()

  useEffect(() => {
    let active = true
    getOnboardingStatus(user.id).then(
      (value) => {
        if (!active) return
        if (value === null) setNoHousehold(true)
        setStatus(value)
      },
      () => active && setStatus(null),
    )
    return () => {
      active = false
    }
  }, [user.id, attempt])

  if (noHousehold) return <Navigate to="/" replace />
  if (status === undefined) return <p className="t-body tone-neutral welcome">{text.loading}</p>
  if (status === null) {
    return (
      <div role="alert" className="welcome">
        <p className="t-body">{text.loadError}</p>
        <Button variant="secondary" onClick={() => setAttempt((value) => value + 1)}>
          {text.retry}
        </Button>
      </div>
    )
  }
  if (!canBuildPlan(status)) return <Navigate to="/" replace />
  return (
    <>
      {/* Not on the first run: there is nowhere else to go until it is answered or put off. */}
      {status.skipped && (
        <div className="welcome-path">
          <Breadcrumb crumbs={trailFor('/boas-vindas')} origin={originFrom(location.state, '/boas-vindas')} />
        </div>
      )}
      <Flow status={status} />
    </>
  )
}

function Flow({ status }: { status: OnboardingStatus }) {
  const navigate = useNavigate()
  const money = useMoneyText()
  const [step, setStep] = useState<Step>(0)
  const [name, setName] = useState(status.displayName ?? '')
  const [income, setIncome] = useState<IncomeAnswers>({
    profile: 'cnpj',
    salaryCents: 0,
    revenueCents: 0,
    costsCents: 0,
    withdrawalCents: 0,
  })
  const [profile, setProfile] = useState<IncomeProfile | null>(null)
  // The withdrawal follows revenue − costs until the user types it.
  const [withdrawalTyped, setWithdrawalTyped] = useState(false)
  const [answers, setAnswers] = useState<SpendingAnswers>(NO_ANSWERS)
  const [fixedCents, setFixedCents] = useState(0)
  const [dailyCents, setDailyCents] = useState(0)
  const [cardsCents, setCardsCents] = useState(0)
  const [savingsType, setSavingsType] = useState<'amount' | 'percent'>('amount')
  const [savingsAmount, setSavingsAmount] = useState(0)
  const [savingsPercent, setSavingsPercent] = useState('')
  const [savingsError, setSavingsError] = useState<string | undefined>()
  const [adjusted, setAdjusted] = useState<Omit<PlanAmounts, 'other'> | null>(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const answered: IncomeAnswers = incomeFor({
    ...income,
    profile: profile ?? 'cnpj',
    withdrawalCents: withdrawalTyped ? income.withdrawalCents : suggestedWithdrawal(income.revenueCents, income.costsCents),
  })
  const incomeCents = profile ? personalIncomeOf(answered) : 0
  const plan: OnboardingPlan = adjusted ? planFromAmounts(incomeCents, adjusted) : suggestPlan(incomeCents, answers)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
      navigate('/', { replace: true })
    } catch {
      setError(text.saveError)
      setBusy(false)
    }
  }

  /** "Fazer depois", or the income skipped: no plan, Início offers "Montar meu plano". */
  const finishWithoutPlan = () => run(() => skipOnboarding(status.householdId, name))

  const start = () =>
    run(() =>
      finishOnboarding({
        householdId: status.householdId,
        displayName: name,
        month: currentMonth(),
        income: answered,
        plan: plan.amounts,
      }),
    )

  const toPlan = (next: SpendingAnswers) => {
    setAnswers(next)
    setAdjusted(null)
    setEditing(false)
    setStep('plan')
  }

  function saveSavings() {
    if (savingsType === 'amount') return toPlan({ ...answers, savings: { type: 'amount', value: savingsAmount } })
    const value = parsePercent(savingsPercent)
    if (value === null) return setSavingsError(text.savingsPercentError)
    setSavingsError(undefined)
    toPlan({ ...answers, savings: { type: 'percent', value } })
  }

  if (step === 'plan') {
    return (
      <PlanResult
        plan={plan}
        editing={editing}
        busy={busy}
        error={error}
        onBack={() => setStep(5)}
        onAdjust={() => {
          setAdjusted(adjusted ?? withoutOther(plan.amounts))
          setEditing((value) => !value)
        }}
        onChange={(key, cents) => setAdjusted({ ...(adjusted ?? withoutOther(plan.amounts)), [key]: cents })}
        onStart={() => void start()}
      />
    )
  }

  const back = step > 0 ? () => setStep((step - 1) as Step) : undefined
  const common = { step, busy, error, onBack: back }

  switch (step) {
    case 0:
      return (
        <StepFrame
          {...common}
          title={text.nameTitle}
          intro={text.nameIntro}
          onSkip={() => {
            setName('')
            setStep(1)
          }}
          onNext={() => setStep(1)}
          extra={
            <div className="welcome__later">
              <Button variant="secondary" block disabled={busy} onClick={() => void finishWithoutPlan()}>
                {text.later}
              </Button>
              <p className="field__help">{text.laterHelp}</p>
            </div>
          }
        >
          <Field label={text.name}>
            {(control) => (
              <input
                {...control}
                className="input"
                type="text"
                autoComplete="given-name"
                maxLength={60}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
        </StepFrame>
      )
    case 1:
      return (
        <StepFrame {...common} title={text.profileTitle} onSkip={() => void finishWithoutPlan()} onNext={() => setStep(2)} nextDisabled={!profile}>
          <ProfileChoice value={profile} onChange={setProfile} />
        </StepFrame>
      )
    case 2: {
      const shown = profile ?? 'cnpj'
      return (
        <StepFrame
          {...common}
          title={text.incomeTitle}
          intro={text.incomeIntro}
          onSkip={() => void finishWithoutPlan()}
          onNext={() => setStep(3)}
          nextDisabled={incomeCents <= 0}
        >
          {(shown === 'clt' || shown === 'both') && (
            <AmountInput label={text.salary} value={income.salaryCents} onChange={(cents) => setIncome({ ...income, salaryCents: cents })} />
          )}
          {(shown === 'cnpj' || shown === 'both') && (
            <>
              <AmountInput label={text.revenue} value={income.revenueCents} onChange={(cents) => setIncome({ ...income, revenueCents: cents })} />
              <AmountInput label={text.costs} value={income.costsCents} onChange={(cents) => setIncome({ ...income, costsCents: cents })} />
              <p className="field__help">{text.costsHelp}</p>
              <AmountInput
                label={text.withdrawal}
                value={answered.withdrawalCents}
                onChange={(cents) => {
                  setWithdrawalTyped(true)
                  setIncome({ ...income, withdrawalCents: cents })
                }}
              />
              <p className="field__help">{text.withdrawalHelp}</p>
            </>
          )}
          <div className="welcome__total" role="status">
            <span className="t-label">{text.personalIncome}</span>
            <strong className="t-heading">
              <Money cents={incomeCents} />
            </strong>
            <span className="t-caption tone-neutral">{text.incomeCaption[shown]}</span>
          </div>
        </StepFrame>
      )
    }
    case 3:
      return (
        <StepFrame
          {...common}
          title={text.fixedTitle}
          intro={text.fixedIntro}
          onSkip={() => {
            setAnswers({ ...answers, fixedCents: null })
            setStep(4)
          }}
          onDontKnow={() => {
            setAnswers({ ...answers, fixedCents: null })
            setStep(4)
          }}
          onNext={() => {
            setAnswers({ ...answers, fixedCents })
            setStep(4)
          }}
        >
          <AmountInput label={text.fixed} value={fixedCents} onChange={setFixedCents} />
          <p className="field__help">{text.fixedSuggestion(money(suggestedFixed(incomeCents)))}</p>
        </StepFrame>
      )
    case 4: {
      const unknown = () => {
        setAnswers({ ...answers, dailyCents: null, cardsCents: null })
        setStep(5)
      }
      return (
        <StepFrame
          {...common}
          title={text.variableTitle}
          intro={text.variableIntro}
          onSkip={unknown}
          onDontKnow={unknown}
          onNext={() => {
            setAnswers({ ...answers, dailyCents, cardsCents })
            setStep(5)
          }}
        >
          <AmountInput label={text.daily} value={dailyCents} onChange={setDailyCents} />
          <p className="field__help">{text.dailyHelp}</p>
          <AmountInput label={text.cards} value={cardsCents} onChange={setCardsCents} />
          <p className="field__help">{text.variableSuggestion(money(suggestedDaily(incomeCents, 0)))}</p>
        </StepFrame>
      )
    }
    case 5: {
      const suggested = suggestPlan(incomeCents, { ...answers, savings: null }).amounts.savings
      return (
        <StepFrame
          {...common}
          title={text.savingsTitle}
          intro={text.savingsIntro}
          onSkip={() => toPlan({ ...answers, savings: null })}
          onDontKnow={() => toPlan({ ...answers, savings: null })}
          onNext={saveSavings}
        >
          <UnitChoice value={savingsType} onChange={setSavingsType} />
          {savingsType === 'amount' ? (
            <AmountInput label={text.savingsAmount} value={savingsAmount} onChange={setSavingsAmount} />
          ) : (
            <Field label={text.savingsPercent} help={text.savingsPercentHelp} error={savingsError}>
              {(control) => (
                <input
                  {...control}
                  className="input"
                  type="text"
                  inputMode="decimal"
                  value={savingsPercent}
                  onChange={(event) => setSavingsPercent(event.target.value)}
                />
              )}
            </Field>
          )}
          {savingsType === 'percent' && parsePercent(savingsPercent) !== null && (
            <p className="t-caption tone-neutral">
              = <Money cents={percentOf(incomeCents, parsePercent(savingsPercent) ?? 0)} />
            </p>
          )}
          <p className="field__help">{text.savingsSuggestion(money(suggested))}</p>
        </StepFrame>
      )
    }
  }
}

function withoutOther(amounts: PlanAmounts): Omit<PlanAmounts, 'other'> {
  return { fixed: amounts.fixed, cards: amounts.cards, daily: amounts.daily, savings: amounts.savings }
}

type StepFrameProps = {
  step: number
  title: string
  intro?: string
  busy: boolean
  error: string | null
  onBack?: () => void
  onSkip: () => void
  onDontKnow?: () => void
  onNext: () => void
  nextDisabled?: boolean
  extra?: ReactNode
  children: ReactNode
}

function StepFrame({ step, title, intro, busy, error, onBack, onSkip, onDontKnow, onNext, nextDisabled, extra, children }: StepFrameProps) {
  return (
    <main className="welcome">
      <Progress step={step} />
      <h1 className="t-title">{title}</h1>
      {intro && <p className="t-body">{intro}</p>}
      <form
        className="welcome__form"
        onSubmit={(event) => {
          event.preventDefault()
          if (!nextDisabled && !busy) onNext()
        }}
      >
        {children}
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" block disabled={busy || nextDisabled}>
          {text.next}
        </Button>
        {onDontKnow && (
          <Button variant="secondary" block disabled={busy} onClick={onDontKnow}>
            {text.dontKnow}
          </Button>
        )}
      </form>
      <div className="welcome__nav">
        {onBack ? (
          <Button variant="ghost" disabled={busy} onClick={onBack}>
            {text.back}
          </Button>
        ) : (
          <span />
        )}
        <Button variant="ghost" disabled={busy} onClick={onSkip}>
          {text.skip}
        </Button>
      </div>
      {extra}
    </main>
  )
}

function Progress({ step }: { step: number }) {
  return (
    <div className="welcome__progress">
      <p className="visually-hidden">{text.progress(step + 1)}</p>
      <ol className="welcome__dots" aria-hidden="true">
        {Array.from({ length: STEPS }, (_, index) => (
          <li key={index} className={index <= step ? 'welcome__dot welcome__dot--done' : 'welcome__dot'} />
        ))}
      </ol>
    </div>
  )
}

function ProfileChoice({ value, onChange }: { value: IncomeProfile | null; onChange: (profile: IncomeProfile) => void }) {
  const labelId = useId()
  return (
    <div role="radiogroup" aria-labelledby={labelId} className="welcome__choices">
      <span id={labelId} className="visually-hidden">
        {text.profileTitle}
      </span>
      {PROFILES.map((profile) => (
        <button
          key={profile}
          type="button"
          role="radio"
          aria-checked={value === profile}
          className="welcome__choice"
          onClick={() => onChange(profile)}
        >
          <span className="t-heading">{text.profiles[profile].label}</span>
          <span className="t-caption tone-neutral">{text.profiles[profile].help}</span>
        </button>
      ))}
    </div>
  )
}

function UnitChoice({ value, onChange }: { value: 'amount' | 'percent'; onChange: (unit: 'amount' | 'percent') => void }) {
  return (
    <div role="radiogroup" aria-label={text.savingsUnit} className="segmented">
      {(['amount', 'percent'] as const).map((unit) => (
        <button
          key={unit}
          type="button"
          role="radio"
          aria-checked={value === unit}
          className="segmented__option"
          onClick={() => onChange(unit)}
        >
          {unit === 'amount' ? text.amount : text.percent}
        </button>
      ))}
    </div>
  )
}

type PlanResultProps = {
  plan: OnboardingPlan
  editing: boolean
  busy: boolean
  error: string | null
  onBack: () => void
  onAdjust: () => void
  onChange: (key: keyof Omit<PlanAmounts, 'other'>, cents: number) => void
  onStart: () => void
}

function PlanResult({ plan, editing, busy, error, onBack, onAdjust, onChange, onStart }: PlanResultProps) {
  const money = useMoneyText()
  const check = ruleCheck(plan)
  const share = (cents: number) => `${hundredthNumber(shareHundredths(cents, plan.incomeCents))}%`
  const keys = Object.keys(text.groups) as (keyof PlanAmounts)[]
  return (
    <main className="welcome">
      <h1 className="t-title">{text.planTitle}</h1>
      <p className="t-body">{text.planIntro(money(plan.incomeCents))}</p>

      {editing ? (
        <div className="welcome__form">
          {EDITABLE.map((key) => (
            <AmountInput key={key} label={text.groups[key]} value={plan.amounts[key]} onChange={(cents) => onChange(key, cents)} />
          ))}
        </div>
      ) : null}

      <ul className="welcome__plan" aria-label={text.planTitle}>
        {keys.map((key) => (
          <li key={key} className="welcome__plan-row">
            <span className="t-body">{text.groups[key]}</span>
            <span className="welcome__plan-values">
              <Money cents={plan.amounts[key]} />
              <span className="t-caption tone-neutral num">{share(plan.amounts[key])}</span>
            </span>
          </li>
        ))}
      </ul>
      {plan.overCents > 0 ? (
        <p className="t-label tone-alert" role="alert">
          {text.over(money(plan.overCents))}
        </p>
      ) : (
        <p className="t-caption tone-neutral">{text.remainder(money(plan.amounts.other))}</p>
      )}

      <section className="welcome__rule" aria-labelledby="welcome-rule">
        <h2 id="welcome-rule" className="t-heading">
          {text.rule}
        </h2>
        <p className="t-caption tone-neutral">{text.ruleIntro}</p>
        <ul className="welcome__plan">
          <RuleRow label={text.ruleRows.fixed} yours={check.fixedShare} rule="50" />
          <RuleRow label={text.ruleRows.variable} yours={check.variableShare} rule="30" />
          <RuleRow label={text.ruleRows.savings} yours={check.savingsShare} rule="20" />
        </ul>
        {check.fixedOver && <p className="t-caption tone-neutral">{text.fixedOver}</p>}
        {check.savingsUnder && <p className="t-caption tone-neutral">{text.savingsUnder}</p>}
        <a className="dash-link" href={RULE_LINK} target="_blank" rel="noopener noreferrer">
          {text.ruleLink} <span className="visually-hidden">{text.newTab}</span>
        </a>
      </section>

      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <Button block disabled={busy || !canStart(plan)} onClick={onStart}>
        {busy ? text.saving : text.start}
      </Button>
      <Button variant="secondary" block disabled={busy} onClick={onAdjust}>
        {editing ? text.doneAdjusting : text.adjust}
      </Button>
      <div className="welcome__nav">
        <Button variant="ghost" disabled={busy} onClick={onBack}>
          {text.back}
        </Button>
      </div>
    </main>
  )
}

function RuleRow({ label, yours, rule }: { label: string; yours: number; rule: string }) {
  return (
    <li className="welcome__plan-row">
      <span className="t-body">{label}</span>
      <span className="t-caption tone-neutral num">{text.ruleLine(hundredthNumber(yours), rule)}</span>
    </li>
  )
}

// "Fundo de emergência" (Contas → Caixinhas, P-9, ADR-056): what the reserve is for, how much the
// household spends a month, the months to cover, the suggested amount and how it moved. The page
// saves the box; this sheet saves the months to cover and counts the suggestion as seen.

import { useEffect, useState, type FormEvent } from 'react'
import type { Account } from '../data/accounts.ts'
import { markSuggestionSeen, saveCoverage, syncEmergencyFund, type EmergencyFundState } from '../data/emergencyFund.ts'
import { goalProgress } from '../domain/balances.ts'
import {
  COVERAGE_OPTIONS,
  defaultCoverage,
  fundTrend,
  suggestedFund,
  type CoverageMonths,
  type FundTrend,
  type MonthlyCost,
} from '../domain/emergencyFund.ts'
import type { IncomeProfile } from '../domain/onboarding.ts'
import { AmountInput } from '../ui/AmountInput.tsx'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { Field } from '../ui/Field.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'

const text = {
  title: 'Fundo de emergência',
  close: 'Fechar',
  cancel: 'Cancelar',
  intro:
    'É uma reserva para imprevistos: perda de renda, problemas de saúde ou consertos urgentes. O valor se baseia no que você gasta, não no que você ganha.',
  loading: 'Carregando…',
  loadError: 'Não foi possível calcular a sugestão.',
  retry: 'Tentar de novo',
  cost: (amount: string, source: string) => `Seu custo mensal: ${amount} (${source})`,
  fromMonths: (months: number) => `mediana de ${months} ${months === 1 ? 'mês' : 'meses'}`,
  fromPlan: 'baseado no plano deste mês',
  noCost: 'Ainda não dá para sugerir um valor. Monte o plano deste mês ou feche um mês com seus gastos anotados.',
  coverage: 'Meses para cobrir',
  months: (months: number) => `${months} meses`,
  recommended: (months: number, reason: string) => `Recomendado: ${months} meses, porque ${reason}.`,
  coverageError: 'Não foi possível salvar os meses. Tente novamente.',
  suggestion: (amount: string) => `Sugestão: ${amount}`,
  trend: (past: string, now: string, change: string) => `há 3 meses: ${past} · agora: ${now} (${change})`,
  costUp: (percent: number) => `Seu custo mensal subiu ${percent}%.`,
  costDown: (percent: number) => `Seu custo mensal caiu ${percent}%.`,
  costSame: 'Seu custo mensal não mudou.',
  follows: '✓ A meta da sua reserva acompanha a sugestão.',
  followsHint: 'Ao salvar um valor diferente da sugestão, a meta deixa de acompanhá-la.',
  saved: (amount: string) => `Você tem ${amount} guardados`,
  ofSuggestion: (percent: number) => ` (${percent}% da sugestão)`,
  create: 'Criar caixinha de reserva',
  useExisting: 'Usar uma caixinha que já tenho',
  pick: 'Qual caixinha é a sua reserva?',
  mark: 'Usar esta caixinha',
  adjust: 'Ajustar meta da reserva',
  goal: 'Meta',
  goalError: 'Informe o valor.',
  save: 'Salvar',
}

function reasonFor(profile: IncomeProfile | null): string {
  if (profile === 'clt') return 'você é CLT'
  return profile === null ? 'você ainda não informou como recebe' : 'sua renda vem do CNPJ'
}

function SaveError({ error }: { error?: string | null }) {
  if (!error) return null
  return (
    <p className="field__error" role="alert">
      {error}
    </p>
  )
}

type EmergencyFundSheetProps = {
  householdId: string
  /** Active savings boxes. */
  boxes: readonly Account[]
  /** Current balance of a box. */
  balanceOf: (account: Account) => number
  busy?: boolean
  error?: string | null
  /** Opens the new box form with this goal (0 = no suggestion yet). */
  onCreate: (goalCents: number) => void
  onMark: (box: Account) => void
  /** Opens the goal form of the marked box. */
  onAdjust: (box: Account, goalCents: number) => void
  /** The marked box's goal was rewritten to follow the suggestion. */
  onGoalChanged: () => void
  onClose: () => void
}

export function EmergencyFundSheet({ householdId, boxes, balanceOf, busy = false, error, onCreate, onMark, onAdjust, onGoalChanged, onClose }: EmergencyFundSheetProps) {
  // undefined = loading; null = failed
  const [facts, setFacts] = useState<EmergencyFundState | null | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    syncEmergencyFund().then(
      (loaded) => {
        if (!active) return
        setFacts(loaded)
        if (loaded.goalUpdated) onGoalChanged()
        // Not seen if it can't be saved: the notice just stays.
        markSuggestionSeen(householdId, loaded.suggestionCents, loaded.months).catch(() => undefined)
      },
      () => active && setFacts(null),
    )
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening and retry
  }, [attempt])

  /** After the months change: the following goal and "seen" move with the suggestion. */
  async function refresh() {
    const loaded = await syncEmergencyFund()
    if (loaded.goalUpdated) onGoalChanged()
    await markSuggestionSeen(householdId, loaded.suggestionCents, loaded.months)
  }

  return (
    <BottomSheet
      open
      title={text.title}
      onClose={onClose}
      action={
        <Button variant="ghost" onClick={onClose}>
          {text.close}
        </Button>
      }
    >
      <div className="item-form">
        <p className="t-body">{text.intro}</p>
        {facts === undefined ? (
          <p className="t-body tone-neutral">{text.loading}</p>
        ) : facts === null ? (
          <div role="alert" className="item-form">
            <p className="t-body">{text.loadError}</p>
            <Button
              variant="secondary"
              onClick={() => {
                setFacts(undefined)
                setAttempt((value) => value + 1)
              }}
            >
              {text.retry}
            </Button>
          </div>
        ) : (
          <Suggestion
            householdId={householdId}
            facts={facts}
            boxes={boxes}
            balanceOf={balanceOf}
            busy={busy}
            error={error}
            onCreate={onCreate}
            onMark={onMark}
            onAdjust={onAdjust}
            onCoverageSaved={() => void refresh().catch(() => undefined)}
          />
        )}
      </div>
    </BottomSheet>
  )
}

type SuggestionProps = Omit<EmergencyFundSheetProps, 'onClose' | 'onGoalChanged'> & {
  facts: EmergencyFundState
  onCoverageSaved: () => void
}

function Suggestion({ householdId, facts, boxes, balanceOf, busy, error, onCreate, onMark, onAdjust, onCoverageSaved }: SuggestionProps) {
  const money = useMoneyText()
  const recommended = defaultCoverage(facts.profile)
  const [coverage, setCoverage] = useState<CoverageMonths>(facts.coverage ?? recommended)
  const [saving, setSaving] = useState(false)
  const [coverageError, setCoverageError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const marked = boxes.find((box) => box.isEmergencyFund)
  const suggestion = suggestedFund(facts.cost.cents, coverage)

  async function choose(months: CoverageMonths) {
    if (saving || months === coverage) return
    const previous = coverage
    setCoverage(months)
    setSaving(true)
    setCoverageError(null)
    try {
      await saveCoverage(householdId, months)
      onCoverageSaved()
    } catch {
      setCoverage(previous)
      setCoverageError(text.coverageError)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {suggestion === 0 ? (
        <p className="t-body tone-neutral">{text.noCost}</p>
      ) : (
        <p className="t-body num">{text.cost(money(facts.cost.cents), costSource(facts.cost))}</p>
      )}
      <div>
        <p className="field__label">{text.coverage}</p>
        <div role="radiogroup" aria-label={text.coverage} className="segmented">
          {COVERAGE_OPTIONS.map((months) => (
            <button
              key={months}
              type="button"
              role="radio"
              aria-checked={coverage === months}
              className="segmented__option"
              onClick={() => void choose(months)}
            >
              {text.months(months)}
            </button>
          ))}
        </div>
        <p className="field__help">{text.recommended(recommended, reasonFor(facts.profile))}</p>
        <SaveError error={coverageError} />
      </div>
      {suggestion > 0 && (
        <p className="t-title num" aria-live="polite">
          {text.suggestion(money(suggestion))}
        </p>
      )}
      <Trend trend={fundTrend(facts.pastCost, facts.cost, coverage)} />
      {marked?.followSuggestion && <p className="t-body">{text.follows}</p>}
      {marked && <SavedLine balanceCents={balanceOf(marked)} suggestionCents={suggestion} />}
      <SaveError error={error} />
      {marked ? (
        <Button block disabled={busy} onClick={() => onAdjust(marked, suggestion)}>
          {text.adjust}
        </Button>
      ) : picking ? (
        <BoxPicker boxes={boxes} busy={busy} onMark={onMark} onCancel={() => setPicking(false)} />
      ) : (
        <>
          <Button block disabled={busy} onClick={() => onCreate(suggestion)}>
            {text.create}
          </Button>
          {boxes.length > 0 && (
            <Button variant="secondary" block disabled={busy} onClick={() => setPicking(true)}>
              {text.useExisting}
            </Button>
          )}
        </>
      )}
    </>
  )
}

function Trend({ trend }: { trend: FundTrend | null }) {
  const money = useMoneyText()
  if (!trend) return null
  const change = `${trend.percent > 0 ? '+' : trend.percent < 0 ? '−' : ''}${Math.abs(trend.percent)}%`
  const reason =
    trend.costPercent > 0 ? text.costUp(trend.costPercent) : trend.costPercent < 0 ? text.costDown(-trend.costPercent) : text.costSame
  return (
    <div>
      <p className="t-body num">{text.trend(money(trend.pastCents), money(trend.nowCents), change)}</p>
      <p className="field__help">{reason}</p>
    </div>
  )
}

function costSource(cost: MonthlyCost): string {
  return cost.months === 0 ? text.fromPlan : text.fromMonths(cost.months)
}

function SavedLine({ balanceCents, suggestionCents }: { balanceCents: number; suggestionCents: number }) {
  const money = useMoneyText()
  const progress = goalProgress(balanceCents, suggestionCents)
  return (
    <p className="t-body num">
      {text.saved(money(balanceCents))}
      {progress && text.ofSuggestion(progress.percent)}
    </p>
  )
}

type BoxPickerProps = { boxes: readonly Account[]; busy?: boolean; onMark: (box: Account) => void; onCancel: () => void }

function BoxPicker({ boxes, busy, onMark, onCancel }: BoxPickerProps) {
  const [boxId, setBoxId] = useState(boxes[0]?.id ?? '')

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const box = boxes.find((candidate) => candidate.id === boxId)
    if (box) onMark(box)
  }

  return (
    <form className="item-form" aria-label={text.useExisting} noValidate onSubmit={handleSubmit}>
      <Field label={text.pick}>
        {(control) => (
          <select {...control} className="input" value={boxId} onChange={(event) => setBoxId(event.target.value)}>
            {boxes.map((box) => (
              <option key={box.id} value={box.id}>
                {box.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Button type="submit" block disabled={busy}>
        {text.mark}
      </Button>
      <Button variant="ghost" block onClick={onCancel}>
        {text.cancel}
      </Button>
    </form>
  )
}

type EmergencyGoalSheetProps = {
  /** The suggestion; with none yet, the box's current goal. */
  initialGoalCents: number
  /** The goal follows the suggestion now. */
  follows?: boolean
  busy?: boolean
  error?: string | null
  onSave: (goalCents: number) => void
  onClose: () => void
}

/** "Ajustar meta da reserva": the marked box's goal, prefilled with the suggestion. */
export function EmergencyGoalSheet({ initialGoalCents, follows = false, busy = false, error, onSave, onClose }: EmergencyGoalSheetProps) {
  const [goal, setGoal] = useState(initialGoalCents)
  const [missing, setMissing] = useState(false)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMissing(goal <= 0)
    if (goal > 0) onSave(goal)
  }

  return (
    <BottomSheet
      open
      title={text.adjust}
      onClose={onClose}
      action={
        <Button variant="ghost" onClick={onClose}>
          {text.cancel}
        </Button>
      }
    >
      <form className="item-form" aria-label={text.adjust} noValidate onSubmit={handleSubmit}>
        <AmountInput label={text.goal} value={goal} onChange={setGoal} autoFocus />
        {follows && <p className="field__help">{text.followsHint}</p>}
        <SaveError error={missing ? text.goalError : error} />
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
      </form>
    </BottomSheet>
  )
}

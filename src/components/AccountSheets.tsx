// Forms of the Contas screen (SCREENS.md §4), each in a BottomSheet built from Field and
// AmountInput. They only collect and validate input; the page saves through src/data/.

import { useEffect, useState, type FormEvent } from 'react'
import type { Account } from '../data/accounts.ts'
import { listTransactions, localDate, type Transaction } from '../data/transactions.ts'
import { accountColor, type AccountColor } from '../domain/accountColor.ts'
import { balanceOn, goalProgress, reconciliationAdjustment } from '../domain/balances.ts'
import { AmountInput } from '../ui/AmountInput.tsx'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { ColorPicker } from '../ui/ColorPicker.tsx'
import { PencilIcon } from '../ui/icons.tsx'
import { Field } from '../ui/Field.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { ProgressBar } from '../ui/ProgressBar.tsx'
import { Tabs } from '../ui/Tabs.tsx'

const text = {
  cancel: 'Cancelar',
  save: 'Salvar',
  name: 'Nome',
  bank: 'Banco',
  bankHelp: 'Opcional.',
  opening: 'Saldo inicial',
  openingHelp: 'O saldo de hoje. Depois disso, o saldo só muda com movimentações.',
  negative: 'Saldo negativo',
  goal: 'Meta',
  goalHelp: 'Deixe em R$ 0,00 para não ter meta.',
  newChecking: 'Nova conta corrente',
  newSavings: 'Nova caixinha',
  newBusiness: 'Nova Conta PJ',
  emergency: 'Esta caixinha é a minha reserva de emergência',
  emergencyHelp: 'A meta acompanha a sugestão. Se você mudar o valor da meta, ela fica fixa.',
  follow: 'Meta acompanha a sugestão',
  followHelp: 'Quando a sugestão do fundo de emergência muda, a meta muda junto.',
  noYield: 'Esta caixinha não rende',
  noYieldHelp: 'Ela sai do lembrete semanal de saldo.',
  checkingName: 'Conta corrente',
  edit: 'Editar',
  editNamed: (name: string) => `Editar ${name}`,
  editTitles: { checking: 'Editar conta corrente', business: 'Editar Conta PJ', savings: 'Editar caixinha', card: 'Editar cartão' },
  businessName: 'Conta PJ',
  businessOpening: 'Saldo atual no banco',
  businessOpeningHelp: 'Quanto a empresa tem hoje na conta. Depois disso, o saldo só muda com receitas, custos, pró-labore e distribuições.',
  reconcileTitle: 'Conferir saldo',
  recorded: (amount: string) => `Saldo no app: ${amount}`,
  real: 'Saldo real no banco',
  difference: (amount: string) => `Diferença de ${amount} vai como não identificado.`,
  matches: 'Os saldos batem. Nada a ajustar.',
  reconcile: 'Conferir',
  amount: 'Valor',
  reason: 'Motivo',
  reasonHelp: 'Obrigatório. Fica visível no extrato.',
  recordTitle: (name: string) => `Registrar valor em ${name}`,
  recordTabs: 'O que registrar',
  deposit: 'Depositar',
  updateBalance: 'Atualizar saldo',
  depositHelp: 'Sai da conta corrente e entra na caixinha.',
  date: 'Data',
  currentBalance: 'Saldo atual (como aparece no banco ou na corretora)',
  appBalance: (amount: string) => `Saldo no app: ${amount}`,
  yield: (amount: string) => `Rendimento: ${amount}`,
  loss: (amount: string) => `Ajuste negativo: ${amount}`,
  nothing: 'Nada a registrar',
  lower: '▲ O saldo informado é menor que o do app',
  lowerHelp: 'A diferença será salva como ajuste negativo (perda ou taxa).',
  confirmLoss: 'Confirmar ajuste negativo',
  back: 'Voltar',
  withdrawTitle: (name: string) => `Resgatar de ${name}`,
  withdrawHelp: 'O resgate tira dinheiro da caixinha, vai para a conta corrente e fica destacado no extrato.',
  withdraw: 'Resgatar',
  balance: 'Saldo',
  goalOf: (amount: string) => `Meta ${amount}`,
  missing: (amount: string) => `Faltam ${amount}`,
  reached: 'Meta alcançada',
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar o saldo.',
  errors: {
    name: 'Informe o nome.',
    amount: 'Informe o valor.',
    reason: 'Informe o motivo do resgate.',
    date: 'Informe a data.',
    future: 'A data não pode ser no futuro.',
    beforeOpening: 'A data não pode ser anterior à criação da caixinha.',
    overBalance: (amount: string) => `O resgate não pode passar do saldo da caixinha (${amount}).`,
  },
}

function CancelButton({ onClose }: { onClose: () => void }) {
  return (
    <Button variant="ghost" onClick={onClose}>
      {text.cancel}
    </Button>
  )
}

function SaveError({ error }: { error?: string | null }) {
  if (!error) return null
  return (
    <p className="field__error" role="alert">
      {error}
    </p>
  )
}

function NegativeCheck({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {text.negative}
    </label>
  )
}

// ---------------------------------------------------------------------------

export type AccountFormValues = {
  name: string
  bank: string
  /** Signed cents. */
  openingBalanceCents: number
  /** Savings only; null = no goal. */
  goalCents: number | null
  /** Only when the form was opened for the emergency fund (ADR-056). */
  isEmergencyFund?: boolean
  /** With it: the goal is the suggested one, so it keeps following it. */
  followSuggestion?: boolean
}

type AccountFormSheetProps = {
  type: 'checking' | 'savings' | 'business'
  /** A savings box for the emergency fund: starts with this name and goal, marked as the reserve. */
  emergency?: { name: string; goalCents: number }
  busy?: boolean
  error?: string | null
  onSave: (values: AccountFormValues) => void
  onClose: () => void
}

/** New checking account, Conta PJ or savings box. The opening balance is set once, here. */
export function AccountFormSheet({ type, emergency, busy = false, error, onSave, onClose }: AccountFormSheetProps) {
  const savings = type === 'savings'
  const business = type === 'business'
  const title = savings ? text.newSavings : business ? text.newBusiness : text.newChecking
  const [name, setName] = useState(savings ? (emergency?.name ?? '') : business ? text.businessName : text.checkingName)
  const [bank, setBank] = useState('')
  const [opening, setOpening] = useState(0)
  const [negative, setNegative] = useState(false)
  const [goal, setGoal] = useState(emergency?.goalCents ?? 0)
  const [isEmergencyFund, setIsEmergencyFund] = useState(true)
  const [nameError, setNameError] = useState<string>()

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) {
      setNameError(text.errors.name)
      return
    }
    setNameError(undefined)
    onSave({
      name: name.trim(),
      bank: bank.trim(),
      openingBalanceCents: negative && !savings ? -opening : opening,
      goalCents: savings && goal > 0 ? goal : null,
      ...(emergency && { isEmergencyFund, followSuggestion: isEmergencyFund && goal === emergency.goalCents }),
    })
  }

  return (
    <BottomSheet open title={title} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <Field label={text.name} error={nameError}>
          {(control) => (
            <input {...control} className="input" autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
          )}
        </Field>
        <Field label={text.bank} help={text.bankHelp}>
          {(control) => (
            <input {...control} className="input" autoComplete="off" value={bank} onChange={(event) => setBank(event.target.value)} />
          )}
        </Field>
        <div>
          <AmountInput label={business ? text.businessOpening : text.opening} value={opening} onChange={setOpening} />
          <p className="field__help">{business ? text.businessOpeningHelp : text.openingHelp}</p>
        </div>
        {!savings && <NegativeCheck checked={negative} onChange={setNegative} />}
        {savings && (
          <div>
            <AmountInput label={text.goal} value={goal} onChange={setGoal} />
            <p className="field__help">{text.goalHelp}</p>
          </div>
        )}
        {emergency && (
          <div>
            <label className="check">
              <input type="checkbox" checked={isEmergencyFund} onChange={(event) => setIsEmergencyFund(event.target.checked)} />
              {text.emergency}
            </label>
            {isEmergencyFund && <p className="field__help">{text.emergencyHelp}</p>}
          </div>
        )}
        <SaveError error={error} />
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
      </form>
    </BottomSheet>
  )
}

// ---------------------------------------------------------------------------

/** "Editar" (pencil + label) on an account's card header; cards have CardEditButton. */
export function AccountEditButton({ account, onClick }: { account: Account; onClick: () => void }) {
  return (
    <Button variant="ghost" className="card-edit" aria-label={text.editNamed(account.name)} onClick={onClick}>
      <PencilIcon size={20} />
      {text.edit}
    </Button>
  )
}

type AccountEditSheetProps = {
  account: Account
  busy?: boolean
  error?: string | null
  onSave: (values: { name: string; bank: string; color: AccountColor; followSuggestion?: boolean; noYield?: boolean }) => void
  onClose: () => void
}

/** Name, bank and color of the checking account, the Conta PJ or a savings box. */
export function AccountEditSheet({ account, busy = false, error, onSave, onClose }: AccountEditSheetProps) {
  const [name, setName] = useState(account.name)
  const [bank, setBank] = useState(account.bank ?? '')
  const [color, setColor] = useState(accountColor(account, account.type))
  const [follow, setFollow] = useState(Boolean(account.followSuggestion))
  const [noYield, setNoYield] = useState(Boolean(account.noYield))
  const [nameError, setNameError] = useState<string>()
  const title = text.editTitles[account.type]

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setNameError(name.trim() ? undefined : text.errors.name)
    if (!name.trim()) return
    onSave({
      name: name.trim(),
      bank: bank.trim(),
      color,
      ...(account.isEmergencyFund && { followSuggestion: follow }),
      ...(account.type === 'savings' && { noYield }),
    })
  }

  return (
    <BottomSheet open title={title} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <Field label={text.name} error={nameError}>
          {(control) => (
            <input {...control} className="input" autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
          )}
        </Field>
        <Field label={text.bank} help={text.bankHelp}>
          {(control) => (
            <input {...control} className="input" autoComplete="off" value={bank} onChange={(event) => setBank(event.target.value)} />
          )}
        </Field>
        <ColorPicker value={color} onChange={setColor} />
        {account.isEmergencyFund && (
          <div>
            <label className="check">
              <input type="checkbox" checked={follow} onChange={(event) => setFollow(event.target.checked)} />
              {text.follow}
            </label>
            <p className="field__help">{text.followHelp}</p>
          </div>
        )}
        {account.type === 'savings' && (
          <div>
            <label className="check">
              <input type="checkbox" checked={noYield} onChange={(event) => setNoYield(event.target.checked)} />
              {text.noYield}
            </label>
            <p className="field__help">{text.noYieldHelp}</p>
          </div>
        )}
        <SaveError error={error} />
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
      </form>
    </BottomSheet>
  )
}

// ---------------------------------------------------------------------------

type ReconcileSheetProps = {
  /** Balance the app computes now. */
  recordedCents: number
  busy?: boolean
  error?: string | null
  onSave: (realCents: number) => void
  onClose: () => void
}

/** "Conferir saldo": the real bank balance; the difference becomes "não identificado" (ADR-009). */
export function ReconcileSheet({ recordedCents, busy = false, error, onSave, onClose }: ReconcileSheetProps) {
  const money = useMoneyText()
  const [real, setReal] = useState(0)
  const [negative, setNegative] = useState(false)
  const realCents = negative ? -real : real
  const difference = reconciliationAdjustment(recordedCents, realCents)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave(realCents)
  }

  return (
    <BottomSheet open title={text.reconcileTitle} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={text.reconcileTitle} noValidate onSubmit={handleSubmit}>
        <p className="t-body tone-neutral num">{text.recorded(money(recordedCents))}</p>
        <AmountInput label={text.real} value={real} onChange={setReal} autoFocus />
        <NegativeCheck checked={negative} onChange={setNegative} />
        <p className={difference === 0 ? 't-body tone-ok' : 't-body tone-estimated'} aria-live="polite">
          {difference === 0 ? `✓ ${text.matches}` : text.difference(money(difference))}
        </p>
        <SaveError error={error} />
        <Button type="submit" block disabled={busy}>
          {text.reconcile}
        </Button>
      </form>
    </BottomSheet>
  )
}

// ---------------------------------------------------------------------------

type RecordMode = 'deposit' | 'balance'
export type { RecordMode }

export type DepositValues = { amountCents: number; date: string }
export type BalanceValues = { balanceCents: number; date: string; allowLoss: boolean }

type RecordValueSheetProps = {
  account: Account
  /** The tab it opens on. */
  mode: RecordMode
  /** A deposit leaves the checking account, so it needs one. */
  needsChecking?: string | null
  busy?: boolean
  error?: string | null
  onDeposit: (values: DepositValues) => void
  onUpdate: (values: BalanceValues) => void
  onClose: () => void
}

/** "Registrar valor" of a savings box: "Depositar" or "Atualizar saldo". */
export function RecordValueSheet({ account, mode: initial, needsChecking, busy = false, error, onDeposit, onUpdate, onClose }: RecordValueSheetProps) {
  const [mode, setMode] = useState<RecordMode>(initial)
  const title = text.recordTitle(account.name)
  return (
    <BottomSheet open title={title} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <Tabs
        label={text.recordTabs}
        tabs={[
          { value: 'deposit', label: text.deposit },
          { value: 'balance', label: text.updateBalance },
        ]}
        value={mode}
        onChange={setMode}
      >
        {mode === 'deposit' ? (
          <DepositForm busy={busy} error={needsChecking ?? error} blocked={Boolean(needsChecking)} onSave={onDeposit} />
        ) : (
          <BalanceForm account={account} busy={busy} error={error} onSave={onUpdate} />
        )}
      </Tabs>
    </BottomSheet>
  )
}

function dateError(date: string, min?: string): string | undefined {
  if (!date) return text.errors.date
  if (date > localDate()) return text.errors.future
  if (min && date < min) return text.errors.beforeOpening
  return undefined
}

function DateField({ value, error, onChange }: { value: string; error?: string; onChange: (value: string) => void }) {
  return (
    <Field label={text.date} error={error}>
      {(control) => (
        <input {...control} className="input" type="date" max={localDate()} value={value} onChange={(event) => onChange(event.target.value)} />
      )}
    </Field>
  )
}

type DepositFormProps = { busy: boolean; error?: string | null; blocked: boolean; onSave: (values: DepositValues) => void }

function DepositForm({ busy, error, blocked, onSave }: DepositFormProps) {
  const [amount, setAmount] = useState(0)
  const [date, setDate] = useState(localDate)
  const [errors, setErrors] = useState<{ amount?: string; date?: string }>({})

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = { amount: amount <= 0 ? text.errors.amount : undefined, date: dateError(date) }
    setErrors(next)
    if (!next.amount && !next.date && !blocked) onSave({ amountCents: amount, date })
  }

  return (
    <form className="item-form" aria-label={text.deposit} noValidate onSubmit={handleSubmit}>
      <p className="movement-note">{text.depositHelp}</p>
      <div>
        <AmountInput label={text.amount} value={amount} onChange={setAmount} autoFocus />
        {errors.amount && (
          <p className="field__error" role="alert">
            {errors.amount}
          </p>
        )}
      </div>
      <DateField value={date} error={errors.date} onChange={setDate} />
      <SaveError error={error} />
      <Button type="submit" block disabled={busy}>
        {text.deposit}
      </Button>
    </form>
  )
}

type BalanceFormProps = { account: Account; busy: boolean; error?: string | null; onSave: (values: BalanceValues) => void }

function BalanceForm({ account, busy, error, onSave }: BalanceFormProps) {
  const money = useMoneyText()
  // undefined = loading; null = failed
  const [transactions, setTransactions] = useState<Transaction[] | null | undefined>(undefined)
  // Null until typed: R$ 0,00 is a balance, an untouched field is not.
  const [real, setReal] = useState<number | null>(null)
  const [date, setDate] = useState(localDate)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    let active = true
    listTransactions({ accountId: account.id }).then(
      (loaded) => active && setTransactions(loaded),
      () => active && setTransactions(null),
    )
    return () => {
      active = false
    }
  }, [account.id])

  const invalidDate = dateError(date, account.openingDate)
  const recorded = transactions && !invalidDate ? balanceOn(account.openingBalanceCents, transactions, date) : null
  const difference = recorded !== null && real !== null ? real - recorded : null

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (real === null || difference === null || difference === 0) return
    if (difference < 0 && !confirming) {
      setConfirming(true)
      return
    }
    onSave({ balanceCents: real, date, allowLoss: difference < 0 })
  }

  return (
    <form className="item-form" aria-label={text.updateBalance} noValidate onSubmit={handleSubmit}>
      <AmountInput
        label={text.currentBalance}
        value={real ?? 0}
        onChange={(cents) => {
          setReal(cents)
          setConfirming(false)
        }}
        autoFocus
      />
      <DateField
        value={date}
        error={invalidDate}
        onChange={(value) => {
          setDate(value)
          setConfirming(false)
        }}
      />
      {transactions === undefined && <p className="t-body tone-neutral">{text.loading}</p>}
      {transactions === null && <SaveError error={text.loadError} />}
      {recorded !== null && (
        <p className="t-body num" aria-live="polite">
          {text.appBalance(money(recorded))}
          {difference !== null &&
            ` · ${difference > 0 ? text.yield(money(difference, true)) : difference < 0 ? text.loss(money(difference)) : text.nothing}`}
        </p>
      )}
      {difference !== null && difference < 0 && (
        <div role="alert">
          <p className="t-body tone-alert">{text.lower}</p>
          <p className="field__help">{text.lowerHelp}</p>
        </div>
      )}
      <SaveError error={error} />
      <Button type="submit" block disabled={busy || difference === null || difference === 0}>
        {confirming ? text.confirmLoss : text.save}
      </Button>
      {confirming && (
        <Button variant="ghost" block onClick={() => setConfirming(false)}>
          {text.back}
        </Button>
      )}
    </form>
  )
}

// ---------------------------------------------------------------------------

type WithdrawSheetProps = {
  account: Account
  /** The box's current balance (a withdrawal cannot exceed it). */
  balanceCents: number
  busy?: boolean
  error?: string | null
  onSave: (values: { amountCents: number; reason: string }) => void
  onClose: () => void
}

/** "Resgatar": needs a reason and is shown in clay. */
export function WithdrawSheet({ account, balanceCents, busy = false, error, onSave, onClose }: WithdrawSheetProps) {
  const money = useMoneyText()
  const [amount, setAmount] = useState(0)
  const [reason, setReason] = useState('')
  const [amountError, setAmountError] = useState<string>()
  const [reasonError, setReasonError] = useState<string>()
  const title = text.withdrawTitle(account.name)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const badAmount =
      amount <= 0
        ? text.errors.amount
        : amount > balanceCents
          ? text.errors.overBalance(money(Math.max(balanceCents, 0)))
          : undefined
    const badReason = !reason.trim() ? text.errors.reason : undefined
    setAmountError(badAmount)
    setReasonError(badReason)
    if (badAmount || badReason) return
    onSave({ amountCents: amount, reason: reason.trim() })
  }

  return (
    <BottomSheet open title={title} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <p className="movement-note movement-note--alert">{text.withdrawHelp}</p>
        <div>
          <AmountInput label={text.amount} value={amount} onChange={setAmount} autoFocus />
          {amountError && (
            <p className="field__error" role="alert">
              {amountError}
            </p>
          )}
        </div>
        <Field label={text.reason} help={text.reasonHelp} error={reasonError}>
          {(control) => (
            <input {...control} className="input" autoComplete="off" value={reason} onChange={(event) => setReason(event.target.value)} />
          )}
        </Field>
        <SaveError error={error} />
        <Button type="submit" block disabled={busy}>
          {text.withdraw}
        </Button>
      </form>
    </BottomSheet>
  )
}

// ---------------------------------------------------------------------------

/** Goal progress of a savings box: bar + what is missing (or "Meta alcançada"). */
export function GoalBar({ balanceCents, goalCents }: { balanceCents: number; goalCents: number }) {
  const money = useMoneyText()
  const progress = goalProgress(balanceCents, goalCents)
  if (!progress) return null
  return (
    <div>
      <ProgressBar goal value={Math.max(balanceCents, 0)} max={goalCents} label={text.goalOf(money(goalCents))} />
      <p className={progress.reached ? 'card__note tone-ok' : 'card__note tone-neutral'}>
        {progress.reached ? `✓ ${text.reached}` : text.missing(money(progress.missingCents))}
      </p>
    </div>
  )
}

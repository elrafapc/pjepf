// Forms of the Contas screen (SCREENS.md §4), each in a BottomSheet built from Field and
// AmountInput. They only collect and validate input; the page saves through src/data/.

import { useEffect, useState, type FormEvent } from 'react'
import type { Account } from '../data/accounts.ts'
import { listTransactions, type Transaction } from '../data/transactions.ts'
import { accountColor, type AccountColor } from '../domain/accountColor.ts'
import { goalProgress, reconciliationAdjustment } from '../domain/balances.ts'
import { AmountInput } from '../ui/AmountInput.tsx'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { ColorPicker } from '../ui/ColorPicker.tsx'
import { PencilIcon } from '../ui/icons.tsx'
import { Field } from '../ui/Field.tsx'
import { Money } from '../ui/Money.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { ProgressBar } from '../ui/ProgressBar.tsx'
import { TransactionList } from './TransactionList.tsx'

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
  titles: {
    deposit: (name: string) => `Depositar em ${name}`,
    yield: (name: string) => `Rendimento de ${name}`,
    withdraw: (name: string) => `Resgatar de ${name}`,
  },
  helps: {
    deposit: 'Sai da conta corrente e entra na caixinha.',
    yield: 'Rendimento creditado pelo banco.',
    withdraw: 'O resgate tira dinheiro da caixinha, vai para a conta corrente e fica destacado no extrato.',
  },
  submit: { deposit: 'Depositar', yield: 'Registrar rendimento', withdraw: 'Resgatar' },
  actionLabels: { deposit: 'Depositar', yield: 'Rendimento', withdraw: 'Resgatar' },
  balance: 'Saldo',
  goalOf: (amount: string) => `Meta ${amount}`,
  missing: (amount: string) => `Faltam ${amount}`,
  reached: 'Meta alcançada',
  movements: 'Movimentações',
  noMovements: 'Nenhuma movimentação ainda.',
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar as movimentações.',
  actions: 'Movimentar caixinha',
  errors: {
    name: 'Informe o nome.',
    amount: 'Informe o valor.',
    reason: 'Informe o motivo do resgate.',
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
}

type AccountFormSheetProps = {
  type: 'checking' | 'savings' | 'business'
  busy?: boolean
  error?: string | null
  onSave: (values: AccountFormValues) => void
  onClose: () => void
}

/** New checking account, Conta PJ or savings box. The opening balance is set once, here. */
export function AccountFormSheet({ type, busy = false, error, onSave, onClose }: AccountFormSheetProps) {
  const savings = type === 'savings'
  const business = type === 'business'
  const title = savings ? text.newSavings : business ? text.newBusiness : text.newChecking
  const [name, setName] = useState(savings ? '' : business ? text.businessName : text.checkingName)
  const [bank, setBank] = useState('')
  const [opening, setOpening] = useState(0)
  const [negative, setNegative] = useState(false)
  const [goal, setGoal] = useState(0)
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
  onSave: (values: { name: string; bank: string; color: AccountColor }) => void
  onClose: () => void
}

/** Name, bank and color of the checking account, the Conta PJ or a savings box. */
export function AccountEditSheet({ account, busy = false, error, onSave, onClose }: AccountEditSheetProps) {
  const [name, setName] = useState(account.name)
  const [bank, setBank] = useState(account.bank ?? '')
  const [color, setColor] = useState(accountColor(account, account.type))
  const [nameError, setNameError] = useState<string>()
  const title = text.editTitles[account.type]

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setNameError(name.trim() ? undefined : text.errors.name)
    if (name.trim()) onSave({ name: name.trim(), bank: bank.trim(), color })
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

export type MovementAction = 'deposit' | 'yield' | 'withdraw'

export type MovementValues = { amountCents: number; reason: string }

type MovementSheetProps = {
  action: MovementAction
  account: Account
  /** The box's current balance (a withdrawal cannot exceed it). */
  balanceCents: number
  busy?: boolean
  error?: string | null
  onSave: (values: MovementValues) => void
  onClose: () => void
}

/** Depositar · Rendimento · Resgatar. A withdrawal needs a reason and is shown in clay. */
export function MovementSheet({ action, account, balanceCents, busy = false, error, onSave, onClose }: MovementSheetProps) {
  const money = useMoneyText()
  const [amount, setAmount] = useState(0)
  const [reason, setReason] = useState('')
  const [amountError, setAmountError] = useState<string>()
  const [reasonError, setReasonError] = useState<string>()
  const withdraw = action === 'withdraw'
  const title = text.titles[action](account.name)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const badAmount =
      amount <= 0
        ? text.errors.amount
        : withdraw && amount > balanceCents
          ? text.errors.overBalance(money(Math.max(balanceCents, 0)))
          : undefined
    const badReason = withdraw && !reason.trim() ? text.errors.reason : undefined
    setAmountError(badAmount)
    setReasonError(badReason)
    if (badAmount || badReason) return
    onSave({ amountCents: amount, reason: reason.trim() })
  }

  return (
    <BottomSheet open title={title} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <p className={withdraw ? 'movement-note movement-note--alert' : 'movement-note'}>{text.helps[action]}</p>
        <div>
          <AmountInput label={text.amount} value={amount} onChange={setAmount} autoFocus />
          {amountError && (
            <p className="field__error" role="alert">
              {amountError}
            </p>
          )}
        </div>
        {withdraw && (
          <Field label={text.reason} help={text.reasonHelp} error={reasonError}>
            {(control) => (
              <input {...control} className="input" autoComplete="off" value={reason} onChange={(event) => setReason(event.target.value)} />
            )}
          </Field>
        )}
        <SaveError error={error} />
        <Button type="submit" block disabled={busy}>
          {text.submit[action]}
        </Button>
      </form>
    </BottomSheet>
  )
}

// ---------------------------------------------------------------------------

type SavingsDetailSheetProps = {
  account: Account
  balanceCents: number
  onAction: (action: MovementAction) => void
  onClose: () => void
}

type Movements = { accountId: string; transactions: Transaction[] | null }

/** A savings box: balance, goal, Depositar · Rendimento · Resgatar and its movements. */
export function SavingsDetailSheet({ account, balanceCents, onAction, onClose }: SavingsDetailSheetProps) {
  const [loaded, setLoaded] = useState<Movements | null>(null)

  useEffect(() => {
    let active = true
    listTransactions({ accountId: account.id }).then(
      (transactions) => active && setLoaded({ accountId: account.id, transactions }),
      () => active && setLoaded({ accountId: account.id, transactions: null }),
    )
    return () => {
      active = false
    }
  }, [account.id])

  const movements = loaded?.accountId === account.id ? loaded.transactions : undefined

  return (
    <BottomSheet open title={account.name} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <div className="item-form">
        <div>
          <p className="stat__label">{account.bank ? `${text.balance} · ${account.bank}` : text.balance}</p>
          <p className={balanceCents < 0 ? 'stat__amount stat__amount--negative' : 'stat__amount'}><Money cents={balanceCents} /></p>
        </div>
        {account.goalCents !== null && <GoalBar balanceCents={balanceCents} goalCents={account.goalCents} />}
        <div className="account-actions" role="group" aria-label={text.actions}>
          {(['deposit', 'yield', 'withdraw'] as const).map((action) => (
            <Button
              key={action}
              variant="secondary"
              className={action === 'withdraw' ? 'btn--danger' : undefined}
              onClick={() => onAction(action)}
            >
              {text.actionLabels[action]}
            </Button>
          ))}
        </div>
        <h3 className="block__title">{text.movements}</h3>
        {movements === undefined ? (
          <p className="t-body tone-neutral">{text.loading}</p>
        ) : movements === null ? (
          <p className="field__error" role="alert">
            {text.loadError}
          </p>
        ) : movements.length === 0 ? (
          <p className="card__empty">{text.noMovements}</p>
        ) : (
          <TransactionList transactions={movements} accountType="savings" label={`${text.movements}: ${account.name}`} />
        )}
      </div>
    </BottomSheet>
  )
}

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

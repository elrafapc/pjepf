// Sheets of Mais › Dívidas (T16): the debt form and "Atualizar saldo do mês".

import { useState, type FormEvent } from 'react'
import type { Debt, DebtBalanceEntry, DebtInput } from '../data/debts.ts'
import { addMonths, compareMonths, currentMonth, monthLabel, type Month } from '../domain/month.ts'
import { AmountInput } from '../ui/AmountInput.tsx'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { ConfirmDelete } from '../ui/ConfirmDelete.tsx'
import { Field } from '../ui/Field.tsx'

const text = {
  cancel: 'Cancelar',
  save: 'Salvar',
  newDebt: 'Nova dívida',
  editDebt: 'Editar dívida',
  name: 'Nome',
  creditor: 'Credor',
  original: 'Valor original',
  startMonth: 'Mês de início',
  installment: 'Valor da parcela',
  installmentHelp: 'Opcional. Deixe em zero se não houver parcela fixa.',
  count: 'Número de parcelas',
  countHelp: 'Opcional.',
  balanceNew: 'Atualizar saldo do mês',
  balanceEdit: 'Editar saldo',
  balanceMonth: 'Mês',
  balanceAmount: 'Saldo devedor',
  balanceHelp: 'O saldo que o banco mostra no extrato, no fim do mês.',
  deleteBalance: 'O saldo deste mês sai da dívida e do gráfico.',
  errors: {
    name: 'Informe o nome.',
    original: 'Informe o valor original.',
    count: 'Informe um número inteiro de parcelas.',
    monthTaken: 'Já existe um saldo neste mês. Edite o que existe.',
  },
}

function CancelButton({ onClose }: { onClose: () => void }) {
  return (
    <Button variant="ghost" onClick={onClose}>
      {text.cancel}
    </Button>
  )
}

/** Months offered: from two years back to a year ahead of the given one. */
function monthOptions(around: Month, extra: readonly Month[]): Month[] {
  const months = Array.from({ length: 37 }, (_, index) => addMonths(around, index - 24))
  return [...new Set([...months, ...extra])].sort(compareMonths)
}

type DebtFormSheetProps = {
  /** Present when editing. */
  debt?: Debt
  busy?: boolean
  error?: string | null
  onSave: (input: DebtInput) => void
  onClose: () => void
}

/** Create or edit a debt: name, creditor, original amount, start month, optional installments. */
export function DebtFormSheet({ debt, busy = false, error, onSave, onClose }: DebtFormSheetProps) {
  const [name, setName] = useState(debt?.name ?? '')
  const [creditor, setCreditor] = useState(debt?.creditor ?? '')
  const [original, setOriginal] = useState(debt?.originalCents ?? 0)
  const [startMonth, setStartMonth] = useState(debt?.startMonth ?? currentMonth())
  const [installment, setInstallment] = useState(debt?.installmentCents ?? 0)
  const [count, setCount] = useState(debt?.installmentCount ? String(debt.installmentCount) : '')
  const [errors, setErrors] = useState<{ name?: string; original?: string; count?: string }>({})
  const title = debt ? text.editDebt : text.newDebt

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsedCount = count.trim() === '' ? null : Number(count.trim())
    const found = {
      name: name.trim() ? undefined : text.errors.name,
      original: original > 0 ? undefined : text.errors.original,
      count:
        parsedCount === null || (Number.isInteger(parsedCount) && parsedCount > 0) ? undefined : text.errors.count,
    }
    setErrors(found)
    if (found.name || found.original || found.count) return
    onSave({
      name,
      creditor,
      originalCents: original,
      startMonth,
      installmentCents: installment > 0 ? installment : null,
      installmentCount: parsedCount,
    })
  }

  return (
    <BottomSheet open title={title} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <Field label={text.name} error={errors.name}>
          {(control) => (
            <input {...control} className="input" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Field label={text.creditor}>
          {(control) => (
            <input
              {...control}
              className="input"
              autoComplete="off"
              value={creditor}
              onChange={(e) => setCreditor(e.target.value)}
            />
          )}
        </Field>
        <div>
          <AmountInput label={text.original} value={original} onChange={setOriginal} />
          {errors.original && (
            <p className="field__error" role="alert">
              {errors.original}
            </p>
          )}
        </div>
        <Field label={text.startMonth}>
          {(control) => (
            <select {...control} className="input" value={startMonth} onChange={(e) => setStartMonth(e.target.value)}>
              {monthOptions(currentMonth(), [startMonth]).map((month) => (
                <option key={month} value={month}>
                  {monthLabel(month)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div>
          <AmountInput label={text.installment} value={installment} onChange={setInstallment} />
          <p className="field__help">{text.installmentHelp}</p>
        </div>
        <Field label={text.count} help={text.countHelp} error={errors.count}>
          {(control) => (
            <input
              {...control}
              className="input num"
              inputMode="numeric"
              autoComplete="off"
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          )}
        </Field>
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
      </form>
    </BottomSheet>
  )
}

type BalanceSheetProps = {
  /** Present when editing: the month stays, only the amount changes; also offers "Excluir". */
  balance?: DebtBalanceEntry
  /** Month the form starts on when adding. */
  month: Month
  /** Months that already have a balance. */
  taken: readonly Month[]
  /** Earliest month offered (the debt's start). */
  from: Month
  busy?: boolean
  error?: string | null
  onSave: (values: { month: Month; balanceCents: number }) => void
  onDelete?: () => void
  onClose: () => void
}

/** "Atualizar saldo do mês": the outstanding balance from the bank statement, one per month. */
export function BalanceSheet({ balance, month, taken, from, busy = false, error, onSave, onDelete, onClose }: BalanceSheetProps) {
  const editing = balance !== undefined
  const [picked, setPicked] = useState(balance?.month ?? month)
  const [amount, setAmount] = useState(balance?.balanceCents ?? 0)
  const [monthError, setMonthError] = useState<string | undefined>()
  const title = editing ? text.balanceEdit : text.balanceNew
  const options = monthOptions(month, [picked]).filter((option) => compareMonths(option, from) >= 0 || option === picked)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing && taken.includes(picked)) return setMonthError(text.errors.monthTaken)
    setMonthError(undefined)
    onSave({ month: picked, balanceCents: amount })
  }

  return (
    <BottomSheet open title={title} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <Field label={text.balanceMonth} error={monthError}>
          {(control) => (
            <select
              {...control}
              className="input"
              value={picked}
              disabled={editing}
              onChange={(e) => setPicked(e.target.value)}
            >
              {options.map((option) => (
                <option key={option} value={option}>
                  {monthLabel(option)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div>
          <AmountInput label={text.balanceAmount} value={amount} onChange={setAmount} autoFocus />
          <p className="field__help">{text.balanceHelp}</p>
        </div>
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
        {editing && onDelete && <ConfirmDelete message={text.deleteBalance} busy={busy} onConfirm={onDelete} />}
      </form>
    </BottomSheet>
  )
}

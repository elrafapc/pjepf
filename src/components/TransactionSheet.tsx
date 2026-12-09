// A checking-statement transaction opened from Contas (T11a). Daily expenses and adjustments are
// edited or deleted here; transactions created by the month plan only point back to their item,
// since undoing them belongs to the item (ADR-017, ADR-018).

import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { listCategories, type Category } from '../data/categories.ts'
import type { Transaction, TransactionEdit } from '../data/transactions.ts'
import { transactionOrigin } from '../domain/balances.ts'
import { AmountInput } from '../ui/AmountInput.tsx'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { Chip } from '../ui/Chip.tsx'
import { ConfirmDelete } from '../ui/ConfirmDelete.tsx'
import { Field } from '../ui/Field.tsx'
import { Money } from '../ui/Money.tsx'

const text = {
  cancel: 'Cancelar',
  close: 'Fechar',
  editExpense: 'Editar gasto',
  editAdjustment: 'Editar não identificado',
  editPreloaded: 'Editar fatura sem detalhe',
  cardRaises: 'Aumenta a fatura.',
  cardLowers: 'Diminui a fatura.',
  cardDeleteMessage: 'O lançamento sai da fatura do cartão.',
  planTitle: 'Lançamento do Mês',
  generatedBy: (name: string) => `Gerado pelo item ${name} do Mês.`,
  planHelp: 'Para mudar o valor ou desfazer, use o item no Mês.',
  openMonth: 'Abrir no Mês',
  amount: 'Valor',
  adjustmentIn: 'Ajuste de entrada: soma ao saldo.',
  adjustmentOut: 'Ajuste de saída: desconta do saldo.',
  category: 'Categoria',
  description: 'Descrição',
  descriptionHelp: 'Opcional.',
  date: 'Data',
  save: 'Salvar',
  deleteMessage: 'O lançamento sai do extrato e o saldo da conta corrente é recalculado.',
  businessDeleteMessage: 'O lançamento sai do extrato e o saldo da Conta PJ é recalculado.',
  loading: 'Carregando categorias…',
  loadError: 'Não foi possível carregar as categorias.',
  errors: {
    amount: 'Informe o valor.',
    category: 'Escolha a categoria.',
    date: 'Informe a data.',
  },
}

function CancelButton({ label = text.cancel, onClose }: { label?: string; onClose: () => void }) {
  return (
    <Button variant="ghost" onClick={onClose}>
      {label}
    </Button>
  )
}

/** "2026-12-08" → "08/12/2026". */
function fullDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
}

/** Month screen of the transaction's competence month, on the tab its item lives in. */
function monthLink(transaction: Transaction, accountType: TransactionSheetProps['accountType']): string {
  // Everything on the Conta PJ comes from CNPJ items, which live in Entradas (ADR-031).
  const tab = accountType !== 'business' && transaction.amountCents < 0 ? 'saidas' : 'entradas'
  return `/mes/${transaction.competenceMonth.slice(0, 7)}?aba=${tab}`
}

type TransactionSheetProps = {
  transaction: Transaction
  /** Wording for a card statement (adjustments and pre-loaded statements, T12); default checking. */
  accountType?: 'checking' | 'card' | 'business'
  busy?: boolean
  error?: string | null
  onSave: (edit: TransactionEdit) => void
  onDelete: () => void
  onClose: () => void
}

export function TransactionSheet(props: TransactionSheetProps) {
  return transactionOrigin(props.transaction) === 'manual' ? <ManualForm {...props} /> : <PlanInfo {...props} />
}

function PlanInfo({ transaction, accountType, onClose }: TransactionSheetProps) {
  const name = transaction.description ?? text.planTitle
  return (
    <BottomSheet open title={name} onClose={onClose} action={<CancelButton label={text.close} onClose={onClose} />}>
      <div className="item-form">
        <div>
          <p className="stat__label">{fullDate(transaction.date)}</p>
          <p className={transaction.amountCents < 0 ? 'stat__amount stat__amount--negative' : 'stat__amount'}>
            <Money cents={transaction.amountCents} />
          </p>
        </div>
        <p className="t-body">{text.generatedBy(name)}</p>
        <p className="field__help">{text.planHelp}</p>
        <Link className="btn btn--secondary btn--block" to={monthLink(transaction, accountType)} onClick={onClose}>
          {text.openMonth}
        </Link>
      </div>
    </BottomSheet>
  )
}

function ManualForm({ transaction, accountType = 'checking', busy = false, error, onSave, onDelete, onClose }: TransactionSheetProps) {
  const expense = transaction.type === 'expense'
  const card = accountType === 'card'
  const title = expense ? text.editExpense : transaction.type === 'preloaded_statement' ? text.editPreloaded : text.editAdjustment
  const signHelp = card
    ? transaction.amountCents < 0
      ? text.cardRaises
      : text.cardLowers
    : transaction.amountCents < 0
      ? text.adjustmentOut
      : text.adjustmentIn
  const [amount, setAmount] = useState(Math.abs(transaction.amountCents))
  const [categoryId, setCategoryId] = useState(transaction.categoryId)
  const [description, setDescription] = useState(transaction.description ?? '')
  const [date, setDate] = useState(transaction.date)
  // undefined = loading; null = failed
  const [categories, setCategories] = useState<Category[] | null | undefined>(expense ? undefined : [])
  const [errors, setErrors] = useState<{ amount?: string; category?: string; date?: string }>({})

  useEffect(() => {
    if (!expense) return
    let active = true
    listCategories({ includeArchived: true }).then(
      // An archived category stays selectable only for the expense that already uses it.
      (list) => active && setCategories(list.filter((item) => !item.archived || item.id === transaction.categoryId)),
      () => active && setCategories(null),
    )
    return () => {
      active = false
    }
  }, [expense, transaction.categoryId])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const category = categories?.find((item) => item.id === categoryId)
    const found = {
      amount: amount <= 0 ? text.errors.amount : undefined,
      category: expense && !category ? text.errors.category : undefined,
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? undefined : text.errors.date,
    }
    setErrors(found)
    if (found.amount || found.category || found.date) return

    const edit: TransactionEdit = { amountCents: amount, description, date }
    if (expense && category) {
      edit.categoryId = category.id
      // As in "+ Gasto", a daily expense without a description shows its category; a description
      // that was only the old category's name follows the new one.
      const oldName = categories?.find((item) => item.id === transaction.categoryId)?.name
      const trimmed = description.trim()
      if (!trimmed || (trimmed === oldName && category.id !== transaction.categoryId)) edit.description = category.name
    }
    onSave(edit)
  }

  let chips = null
  if (expense) {
    if (categories === undefined) chips = <p className="t-body tone-neutral">{text.loading}</p>
    else if (categories === null)
      chips = (
        <p className="field__error" role="alert">
          {text.loadError}
        </p>
      )
    else
      chips = (
        <div role="group" aria-label={text.category} className="chip-row">
          {categories.map((category) => (
            <Chip key={category.id} selected={category.id === categoryId} onClick={() => setCategoryId(category.id)}>
              {category.name}
            </Chip>
          ))}
        </div>
      )
  }

  return (
    <BottomSheet open title={title} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <div>
          <AmountInput label={text.amount} value={amount} onChange={setAmount} />
          {errors.amount && (
            <p className="field__error" role="alert">
              {errors.amount}
            </p>
          )}
          {!expense && <p className="field__help">{signHelp}</p>}
        </div>
        {expense && (
          <div>
            <p className="field__label" aria-hidden="true">
              {text.category}
            </p>
            {chips}
            {errors.category && (
              <p className="field__error" role="alert">
                {errors.category}
              </p>
            )}
          </div>
        )}
        <Field label={text.description} help={text.descriptionHelp}>
          {(control) => (
            <input
              {...control}
              className="input"
              autoComplete="off"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          )}
        </Field>
        <Field label={text.date} error={errors.date}>
          {(control) => (
            <input {...control} className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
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
        <ConfirmDelete
          message={card ? text.cardDeleteMessage : accountType === 'business' ? text.businessDeleteMessage : text.deleteMessage} busy={busy} onConfirm={onDelete} />
      </form>
    </BottomSheet>
  )
}

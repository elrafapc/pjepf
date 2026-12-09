// "+ Gasto" (SCREENS.md §3): daily spending in three steps (amount, category, Salvar). The
// expense comes out of the checking account today, with its category (T11, ADR-020).
// Cards ("Pago com" a card, installments) come in T12; for now only "Débito".

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { NoCheckingAccountError, requireCheckingAccount } from '../data/accounts.ts'
import { getCategoryUsage, listCategories, type Category } from '../data/categories.ts'
import { createDailyExpense, localDate } from '../data/transactions.ts'
import { sortByUsage } from '../domain/daily.ts'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { Chip } from '../ui/Chip.tsx'
import { Field } from '../ui/Field.tsx'
import { formatAmount, pressKey } from '../ui/format.ts'

const text = {
  title: 'Novo gasto',
  cancel: 'Cancelar',
  amount: 'Valor',
  where: 'hoje · débito na conta corrente',
  category: 'Categoria',
  paidWith: 'Pago com',
  debit: 'Débito',
  description: 'Descrição (opcional)',
  keypad: 'Teclado numérico',
  backspace: 'Apagar',
  save: 'Salvar gasto',
  loading: 'Carregando categorias…',
  loadError: 'Não foi possível carregar as categorias.',
  retry: 'Tentar de novo',
  noCategories: 'Nenhuma categoria ativa.',
  manageCategories: 'Criar em Categorias',
  errors: {
    amount: 'Informe o valor.',
    category: 'Escolha a categoria.',
    noChecking: 'Cadastre a conta corrente em Contas para registrar o gasto.',
    save: 'Não foi possível salvar. Tente novamente.',
  },
}

/** Days of history that decide "most used first". */
const USAGE_DAYS = 90
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'] as const

function daysAgo(days: number, now = new Date()): string {
  const date = new Date(now)
  date.setDate(date.getDate() - days)
  return localDate(date)
}

export type SavedExpense = { amountCents: number; categoryName: string }

type QuickExpenseProps = {
  open: boolean
  onClose: () => void
  /** Called after the expense was saved (the sheet closes itself through onClose). */
  onSaved: (expense: SavedExpense) => void
}

export function QuickExpense({ open, ...props }: QuickExpenseProps) {
  if (!open) return null
  return <QuickExpenseForm {...props} />
}

function QuickExpenseForm({ onClose, onSaved }: Omit<QuickExpenseProps, 'open'>) {
  // undefined = loading; null = failed
  const [categories, setCategories] = useState<Category[] | null | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [cents, setCents] = useState(0)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    Promise.all([listCategories(), getCategoryUsage(daysAgo(USAGE_DAYS))]).then(
      ([list, usage]) => active && setCategories(sortByUsage(list, usage)),
      () => active && setCategories(null),
    )
    return () => {
      active = false
    }
  }, [attempt])

  // A physical keyboard types into the amount too, unless the description has focus.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select') || event.metaKey || event.ctrlKey || event.altKey) return
      if (/^[0-9]$/.test(event.key)) setCents((value) => pressKey(value, event.key))
      else if (event.key === 'Backspace') setCents((value) => pressKey(value, 'backspace'))
      else return
      event.preventDefault()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  function press(key: string) {
    setError(null)
    setCents((value) => pressKey(value, key))
  }

  async function save() {
    const category = categories?.find((item) => item.id === categoryId)
    if (cents <= 0) return setError(text.errors.amount)
    if (!category) return setError(text.errors.category)
    setBusy(true)
    setError(null)
    try {
      const account = await requireCheckingAccount()
      // Without a description, the statement shows the category.
      await createDailyExpense({
        account,
        amountCents: cents,
        categoryId: category.id,
        description: description.trim() || category.name,
      })
      onSaved({ amountCents: cents, categoryName: category.name })
      onClose()
    } catch (failure) {
      setError(failure instanceof NoCheckingAccountError ? text.errors.noChecking : text.errors.save)
      setBusy(false)
    }
  }

  let chips
  if (categories === undefined) {
    chips = <p className="t-body tone-neutral">{text.loading}</p>
  } else if (categories === null) {
    chips = (
      <div role="alert" className="quick-expense__notice">
        <p className="t-body">{text.loadError}</p>
        <Button
          variant="secondary"
          onClick={() => {
            setCategories(undefined)
            setAttempt((value) => value + 1)
          }}
        >
          {text.retry}
        </Button>
      </div>
    )
  } else if (categories.length === 0) {
    chips = (
      <p className="t-body">
        {text.noCategories}{' '}
        <Link to="/mais/categorias" onClick={onClose}>
          {text.manageCategories}
        </Link>
      </p>
    )
  } else {
    chips = (
      <div role="group" aria-label={text.category} className="chip-row">
        {categories.map((category) => (
          <Chip
            key={category.id}
            selected={category.id === categoryId}
            onClick={() => {
              setError(null)
              setCategoryId(category.id)
            }}
          >
            {category.name}
          </Chip>
        ))}
      </div>
    )
  }

  return (
    <BottomSheet
      open
      title={text.title}
      onClose={onClose}
      action={
        <Button variant="ghost" onClick={onClose}>
          {text.cancel}
        </Button>
      }
    >
      <div className="quick-expense">
        <div className="quick-expense__amount-block">
          <output className="quick-expense__amount" aria-label={`${text.amount}: ${formatAmount(cents)}`}>
            {formatAmount(cents)}
          </output>
          <p className="quick-expense__where">{text.where}</p>
        </div>

        <div>
          <p className="field__label" aria-hidden="true">
            {text.category}
          </p>
          {chips}
        </div>

        <div>
          <p className="field__label" aria-hidden="true">
            {text.paidWith}
          </p>
          <div role="group" aria-label={text.paidWith} className="chip-row">
            <Chip selected onClick={() => undefined}>
              {text.debit}
            </Chip>
          </div>
        </div>

        <Field label={text.description}>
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

        <div role="group" aria-label={text.keypad} className="keypad">
          {KEYS.map((key) => (
            <button key={key} type="button" className="keypad__key" onClick={() => press(key)}>
              {key}
            </button>
          ))}
          <button type="button" className="keypad__key" aria-label={text.backspace} onClick={() => press('backspace')}>
            ⌫
          </button>
        </div>

        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <Button block disabled={busy} onClick={() => void save()}>
          {text.save}
        </Button>
      </div>
    </BottomSheet>
  )
}

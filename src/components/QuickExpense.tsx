// "+ Gasto" (SCREENS.md §3), the one place to log spending (P-2a, ADR-044). "À vista" (debit or
// Pix) comes out of the checking account today, with its category (T11, ADR-020). Paid with a
// card, it is a card purchase, one-time or in installments, on the statements it falls in (T12,
// ADR-008), on the purchase date chosen (ADR-042). The sheet fits the screen: amount on top,
// keypad and save buttons at the bottom, and only the fields between them scroll. From 1024px
// there is no keypad: the amount is typed in its field.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { NoCheckingAccountError, requireCheckingAccount } from '../data/accounts.ts'
import { getCategoryUsage, listCategories, type Category } from '../data/categories.ts'
import { createCardPurchase, listCards, type Card } from '../data/cards.ts'
import { createDailyExpense, localDate } from '../data/transactions.ts'
import { sortByUsage } from '../domain/daily.ts'
import { purchasePreview } from '../domain/installments.ts'
import { monthLabel } from '../domain/month.ts'
import { AmountInput } from '../ui/AmountInput.tsx'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { ButtonGroup } from '../ui/ButtonGroup.tsx'
import { Chip } from '../ui/Chip.tsx'
import { Field } from '../ui/Field.tsx'
import { formatAmount, pressKey, shortDate } from '../ui/format.ts'
import { Toast } from '../ui/Toast.tsx'
import { useIsDesktop } from '../ui/useIsDesktop.ts'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { InstallmentPicker } from './InstallmentPicker.tsx'
import { CardPicker, StatementPreview } from './PurchaseParts.tsx'

const text = {
  title: 'Novo gasto',
  cancel: 'Cancelar',
  amount: 'Valor',
  where: 'hoje · débito ou Pix na conta corrente',
  whereCard: (day: string, card: string, month: string) => `${day} · ${card} · fatura de ${month}`,
  today: 'hoje',
  date: 'Data da compra',
  category: 'Categoria',
  paidWith: 'Pago com',
  upfront: 'À vista',
  description: 'Descrição (opcional)',
  keypad: 'Teclado numérico',
  backspace: 'Apagar',
  saveAndNext: 'Salvar e lançar outro',
  saveAndClose: 'Salvar e fechar',
  saved: (description: string, amount: string) => `Lançado: ${description} ${amount}`,
  loading: 'Carregando categorias…',
  loadError: 'Não foi possível carregar as categorias.',
  retry: 'Tentar de novo',
  noCategories: 'Nenhuma categoria ativa.',
  manageCategories: 'Criar em Categorias',
  errors: {
    amount: 'Informe o valor.',
    installments: 'Informe o número de parcelas.',
    date: 'Informe a data da compra.',
    split: 'O valor é pequeno demais para tantas parcelas.',
    category: 'Escolha a categoria.',
    card: 'Não foi possível carregar o cartão. Escolha outra forma de pagamento.',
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
  /** Called after each expense is saved; "Salvar e fechar" then closes through onClose. */
  onSaved: (expense: SavedExpense) => void
  /** Opens with this card chosen in "Pago com" ("Lançar compra" in the card detail). */
  initialCardId?: string
}

/** "hoje · Cartão A · fatura de jan/2027", or the date when it is not today. */
function cardWhere(card: Card, date: string): string {
  const invoice = purchasePreview(date, 0, 1, card)?.invoiceMonth
  const day = date === localDate() ? text.today : shortDate(date)
  return invoice ? text.whereCard(day, card.name, monthLabel(invoice)) : card.name
}

export function QuickExpense({ open, ...props }: QuickExpenseProps) {
  if (!open) return null
  return <QuickExpenseForm {...props} />
}

function QuickExpenseForm({ onClose, onSaved, initialCardId }: Omit<QuickExpenseProps, 'open'>) {
  const money = useMoneyText()
  // undefined = loading; null = failed
  const [categories, setCategories] = useState<Category[] | null | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [cents, setCents] = useState(0)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [description, setDescription] = useState('')
  const [cards, setCards] = useState<Card[]>([])
  // null = "À vista" (checking account)
  const [cardId, setCardId] = useState<string | null>(initialCardId ?? null)
  const [installments, setInstallments] = useState(1)
  const [date, setDate] = useState(localDate)
  const [toast, setToast] = useState<string | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const desktop = useIsDesktop()
  // The keypad display on a phone, the input on a computer.
  const amountRef = useRef<HTMLOutputElement>(null)
  const amountInputRef = useRef<HTMLInputElement>(null)
  const [dateOpen, setDateOpen] = useState(false)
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

  // Without cards (or if they fail to load) only "À vista" is offered.
  useEffect(() => {
    let active = true
    listCards().then(
      // Cards out of use are not offered (ADR-061).
      (list) => active && setCards(list.filter((card) => card.inUse !== false)),
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [])

  // On a computer the sheet opens ready to type the amount (this runs after the sheet's own focus).
  useEffect(() => {
    amountInputRef.current?.focus()
  }, [])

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

  const card = cards.find((item) => item.id === cardId) ?? null

  function payWith(id: string | null) {
    setError(null)
    setCardId(id)
    if (id === null) setDateOpen(false)
  }

  /** "À vista" is always today; a card purchase takes the date typed. */
  const purchaseDate = card ? date : localDate()

  async function save(next: boolean) {
    const category = categories?.find((item) => item.id === categoryId)
    if (cents <= 0) return setError(text.errors.amount)
    if (!category) return setError(text.errors.category)
    // A preselected card that has not loaded must never turn into a debit.
    if (cardId !== null && !card) return setError(text.errors.card)
    if (card && installments < 1) return setError(text.errors.installments)
    if (card && cents < installments) return setError(text.errors.split)
    if (card && !purchasePreview(date, cents, installments, card)) {
      setDateOpen(true)
      return setError(text.errors.date)
    }
    setBusy(true)
    setError(null)
    // Without a description, the statement shows the category.
    const label = description.trim() || category.name
    try {
      if (card) {
        await createCardPurchase(card, { amountCents: cents, installments, categoryId: category.id, description: label, date })
      } else {
        const account = await requireCheckingAccount()
        await createDailyExpense({ account, amountCents: cents, categoryId: category.id, description: label })
      }
      onSaved({ amountCents: cents, categoryName: category.name })
      if (!next) return onClose()
      // Keeps the account or card, the date and the category; the rest starts over.
      setToast(text.saved(label, money(cents)))
      setCents(0)
      setDescription('')
      setInstallments(1)
      setBusy(false)
      ;(amountInputRef.current ?? amountRef.current)?.focus()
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
      className="sheet--fit"
      title={text.title}
      onClose={onClose}
      action={
        <Button variant="ghost" onClick={onClose}>
          {text.cancel}
        </Button>
      }
    >
      <div className="quick-expense">
        <div className="quick-expense__top">
          {desktop ? (
            <AmountInput
              label={text.amount}
              value={cents}
              inputRef={amountInputRef}
              onChange={(value) => {
                setError(null)
                setCents(value)
              }}
            />
          ) : (
            <output
              ref={amountRef}
              tabIndex={-1}
              className="quick-expense__amount"
              aria-label={`${text.amount}: ${formatAmount(cents)}`}
            >
              {formatAmount(cents)}
            </output>
          )}
          {card ? (
            // The context line of a card purchase opens its date.
            <button
              type="button"
              className="quick-expense__where quick-expense__where--button"
              aria-expanded={dateOpen}
              onClick={() => setDateOpen((value) => !value)}
            >
              {cardWhere(card, purchaseDate)}
              <span aria-hidden="true"> ▾</span>
            </button>
          ) : (
            <p className="quick-expense__where">{text.where}</p>
          )}
        </div>

        <div className="quick-expense__middle">
          <div className="quick-expense__strip">
            <p className="field__label" aria-hidden="true">
              {text.paidWith}
            </p>
            <CardPicker
              label={text.paidWith}
              cards={cards}
              value={cardId}
              onChange={payWith}
              before={
                <Chip selected={cardId === null} onClick={() => payWith(null)}>
                  {text.upfront}
                </Chip>
              }
            />
          </div>

          {card && (
            <>
              {dateOpen && (
                <Field label={text.date}>
                  {(control) => (
                    <input {...control} className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
                  )}
                </Field>
              )}
              <div>
                <InstallmentPicker value={installments} onChange={setInstallments} totalCents={cents} />
                <StatementPreview card={card} date={date} totalCents={cents} installments={installments} />
              </div>
            </>
          )}

          {/* No visible label: the chips speak for themselves and the line it saves keeps them on screen. */}
          <div className="quick-expense__strip">{chips}</div>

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
        </div>

        <div className="quick-expense__bottom">
          {error && (
            <p className="field__error" role="alert">
              {error}
            </p>
          )}
          <Toast message={toast} onDone={clearToast} />
          {!desktop && (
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
          )}
          <ButtonGroup fill>
            <Button variant="secondary" disabled={busy} onClick={() => void save(true)}>
              {text.saveAndNext}
            </Button>
            <Button disabled={busy} onClick={() => void save(false)}>
              {text.saveAndClose}
            </Button>
          </ButtonGroup>
        </div>
      </div>
    </BottomSheet>
  )
}

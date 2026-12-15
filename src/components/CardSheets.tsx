// Credit-card forms and the statement panel (SCREENS.md §2 Cartões, §4 Cartões; T12). The
// sheets only collect and validate input; pages save through src/data/cards.ts. Card edit and
// delete, and pre-loaded statements ("Faturas já existentes"), come from the T12 follow-up.

import { useEffect, useState, type FormEvent } from 'react'
import type { Card, CardPurchase, CardPurchaseInput } from '../data/cards.ts'
import { listCategories, type Category } from '../data/categories.ts'
import { accountColor, type AccountColor } from '../domain/accountColor.ts'
import { statementAdjustment, statementDates, type StatementSummary } from '../domain/installments.ts'
import { compareMonths, monthLabel, type Month } from '../domain/month.ts'
import { AmountInput } from '../ui/AmountInput.tsx'
import { Badge } from '../ui/Badge.tsx'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { ButtonGroup } from '../ui/ButtonGroup.tsx'
import { Chip } from '../ui/Chip.tsx'
import { ColorPicker } from '../ui/ColorPicker.tsx'
import { ConfirmDelete } from '../ui/ConfirmDelete.tsx'
import { Field, type FieldControlProps } from '../ui/Field.tsx'
import { shortDate } from '../ui/format.ts'
import { Money } from '../ui/Money.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { PencilIcon } from '../ui/icons.tsx'
import { InstallmentPicker } from './InstallmentPicker.tsx'
import { StatementPreview } from './PurchaseParts.tsx'

const DAYS = Array.from({ length: 31 }, (_, index) => index + 1)

const text = {
  cancel: 'Cancelar',
  inUse: 'Cartão em uso',
  inUseHelp: 'Desligue quando parar de usar o cartão. O histórico continua.',
  outOfUse: 'Fora de uso: só aparece nos meses em que tem valor e não entra no "+ Gasto".',
  save: 'Salvar',
  newCard: 'Novo cartão',
  editCard: 'Editar cartão',
  edit: 'Editar',
  editNamed: (name: string) => `Editar ${name}`,
  name: 'Nome do cartão',
  namePlaceholder: 'Ex.: Santander Rafael',
  nameHelp: 'Só para você reconhecer o cartão.',
  deleteCard: 'O cartão é excluído.',
  archiveCard:
    'O cartão tem lançamentos, então é arquivado: some de Contas e do "+ Gasto", e o histórico continua guardado.',
  bank: 'Banco',
  bankHelp: 'Opcional.',
  closingDay: 'Dia do fechamento',
  closingHelp: 'Compras a partir deste dia vão para a fatura seguinte.',
  dueDay: 'Dia do vencimento',
  pickDay: 'Escolha o dia',
  statementOf: (month: string) => `Fatura de ${month}`,
  monthStatement: (due: string) => `Fatura do mês · vence ${due}`,
  closes: (closing: string) => `fecha ${closing}`,
  dates: (closing: string, due: string) => `fecha ${closing} · vence ${due}`,
  paidOf: (paid: string, remaining: string) => `Pago ${paid} · falta ${remaining}`,
  badges: { none: 'Sem registro', empty: 'Sem lançamentos', open: 'Aberta', due: 'A pagar', partial: 'Paga em parte', paid: 'Paga' },
  reconcile: 'Informar fatura real',
  pay: 'Pagar fatura',
  reconcileTitle: (month: string) => `Fatura real de ${month}`,
  recorded: (amount: string) => `No app: ${amount}`,
  real: 'Valor da fatura no banco',
  difference: (amount: string) => `Diferença de ${amount} vai como não identificado no cartão.`,
  matches: 'Os valores batem. Nada a ajustar.',
  confirm: 'Conferir',
  payTitle: (card: string, month: string) => `Pagar fatura ${card} · ${month}`,
  payAmount: 'Valor do pagamento',
  payHelp: 'Sai da conta corrente. Não conta como gasto: as compras já foram contadas.',
  payOver: (amount: string) => `O pagamento passa do que falta (${amount}).`,
  preloadNew: 'Nova fatura já existente',
  preloadEdit: 'Editar fatura já existente',
  preloadHelp:
    'O que o banco já mostra nesta fatura (parcelas de compras de antes do app). Compras lançadas no app somam a este valor.',
  preloadMonth: 'Mês da fatura',
  preloadMonthHelp: 'O mês do vencimento.',
  preloadAmount: 'Valor da fatura',
  preloadDelete: 'O valor sai da fatura deste mês.',
  editPurchase: 'Editar compra',
  total: 'Valor total',
  category: 'Categoria',
  description: 'Descrição',
  descriptionHelp: 'Opcional.',
  date: 'Data da compra',
  dateHelp: 'Decide a primeira fatura.',
  deletePurchase: (count: number) =>
    count > 1 ? `As ${count} parcelas saem das faturas.` : 'A compra sai da fatura.',
  loading: 'Carregando categorias…',
  loadError: 'Não foi possível carregar as categorias.',
  errors: {
    name: 'Informe o nome.',
    closingDay: 'Informe o dia do fechamento (de 1 a 31).',
    dueDay: 'Informe o dia do vencimento (de 1 a 31).',
    monthTaken: 'Este cartão já tem uma fatura lançada neste mês. Edite a que existe.',
    amount: 'Informe o valor.',
    installments: 'Informe o número de parcelas.',
    split: 'O valor é pequeno demais para tantas parcelas.',
    category: 'Escolha a categoria.',
    date: 'Informe a data.',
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

function FieldError({ error }: { error?: string }) {
  if (!error) return null
  return (
    <p className="field__error" role="alert">
      {error}
    </p>
  )
}


// ---------------------------------------------------------------------------

/** "Editar" (pencil + label, 48px) on a card's header; opens CardFormSheet for that card. */
export function CardEditButton({ card, onClick }: { card: Card; onClick: () => void }) {
  return (
    <Button variant="ghost" className="card-edit" aria-label={text.editNamed(card.name)} onClick={onClick}>
      <PencilIcon size={20} />
      {text.edit}
    </Button>
  )
}

export type CardFormValues = {
  name: string
  bank: string
  closingDay: number
  dueDay: number
  /** Only when picked in "Editar cartão". */
  color?: AccountColor
  /** Only when the switch was moved in "Editar cartão". */
  inUse?: boolean
}

/** A closing or due day: required, 1–31. */
function validDay(value: string): boolean {
  const day = Number(value)
  return value !== '' && Number.isInteger(day) && day >= 1 && day <= 31
}

type CardFormSheetProps = {
  /** When given, edits this card and offers "Excluir"; otherwise creates one. */
  card?: Card
  /** The card has transactions: "Excluir" archives it instead (history kept). */
  hasHistory?: boolean
  busy?: boolean
  error?: string | null
  onSave: (values: CardFormValues) => void
  onDelete?: () => void
  onClose: () => void
}

/** New or existing card: name, bank, closing and due days; an existing one can be deleted. */
export function CardFormSheet({ card, hasHistory = false, busy = false, error, onSave, onDelete, onClose }: CardFormSheetProps) {
  const [name, setName] = useState(card?.name ?? '')
  const [bank, setBank] = useState(card?.bank ?? '')
  const [closingDay, setClosingDay] = useState(card ? String(card.closingDay) : '')
  const [dueDay, setDueDay] = useState(card ? String(card.dueDay) : '')
  const [errors, setErrors] = useState<{ name?: string; closing?: string; due?: string }>({})
  const [color, setColor] = useState<AccountColor>()
  const [inUse, setInUse] = useState(card?.inUse !== false)
  const title = card ? text.editCard : text.newCard

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const found = {
      name: name.trim() ? undefined : text.errors.name,
      closing: validDay(closingDay) ? undefined : text.errors.closingDay,
      due: validDay(dueDay) ? undefined : text.errors.dueDay,
    }
    setErrors(found)
    if (found.name || found.closing || found.due) return
    onSave({
      name: name.trim(),
      bank: bank.trim(),
      closingDay: Number(closingDay),
      dueDay: Number(dueDay),
      ...(color && { color }),
      ...(card && inUse !== (card.inUse !== false) && { inUse }),
    })
  }

  function daySelect(value: string, onChange: (value: string) => void) {
    return (control: FieldControlProps) => (
      <select {...control} className="input" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{text.pickDay}</option>
        {DAYS.map((day) => (
          <option key={day} value={day}>
            {day}
          </option>
        ))}
      </select>
    )
  }

  return (
    <BottomSheet open title={title} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <Field label={text.name} help={text.nameHelp} error={errors.name}>
          {(control) => (
            <input
              {...control}
              className="input"
              autoComplete="off"
              placeholder={text.namePlaceholder}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <Field label={text.bank} help={text.bankHelp}>
          {(control) => (
            <input {...control} className="input" autoComplete="off" value={bank} onChange={(event) => setBank(event.target.value)} />
          )}
        </Field>
        <Field label={text.closingDay} help={text.closingHelp} error={errors.closing}>
          {daySelect(closingDay, setClosingDay)}
        </Field>
        <Field label={text.dueDay} error={errors.due}>
          {daySelect(dueDay, setDueDay)}
        </Field>
        {card && <ColorPicker value={color ?? accountColor(card, 'card')} onChange={setColor} />}
        {card && (
          <div>
            <label className="check">
              <input type="checkbox" role="switch" checked={inUse} onChange={(event) => setInUse(event.target.checked)} />
              {text.inUse}
            </label>
            <p className="t-caption tone-neutral">{inUse ? text.inUseHelp : text.outOfUse}</p>
          </div>
        )}
        <SaveError error={error} />
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
        {card && onDelete && (
          <ConfirmDelete message={hasHistory ? text.archiveCard : text.deleteCard} busy={busy} onConfirm={onDelete} />
        )}
      </form>
    </BottomSheet>
  )
}

// ---------------------------------------------------------------------------

type BadgeInfo = { tone: 'neutral' | 'estimated' | 'ok'; label: string }

/** Paid ✓, still taking purchases, or closed and waiting for payment. */
function statementBadge(summary: StatementSummary, card: Card, today: string): BadgeInfo {
  if (!summary.recorded) return { tone: 'neutral', label: text.badges.none }
  if (summary.status === 'paid') return { tone: 'ok', label: `✓ ${text.badges.paid}` }
  if (summary.status === 'empty') return { tone: 'neutral', label: text.badges.empty }
  const { closingDate } = statementDates(summary.invoiceMonth, card)
  if (today < closingDate) return { tone: 'neutral', label: text.badges.open }
  return { tone: 'estimated', label: `• ${summary.status === 'partial' ? text.badges.partial : text.badges.due}` }
}

type StatementPanelProps = {
  card: Card
  summary: StatementSummary
  today: string
  /** The statement of the selected month (Mês → Cartões), labelled by its due date. */
  ofMonth?: boolean
  onReconcile: () => void
  onPay: () => void
}

/** A statement: total, closing/due dates, status, "Informar fatura real" and "Pagar fatura". */
export function StatementPanel({ card, summary, today, ofMonth = false, onReconcile, onPay }: StatementPanelProps) {
  const money = useMoneyText()
  const dates = statementDates(summary.invoiceMonth, card)
  const badge = statementBadge(summary, card, today)
  const label = ofMonth
    ? text.monthStatement(shortDate(dates.dueDate))
    : text.statementOf(monthLabel(summary.invoiceMonth))
  return (
    <div className="statement">
      <p className="stat__label">
        {label} ·{' '}
        {ofMonth ? text.closes(shortDate(dates.closingDate)) : text.dates(shortDate(dates.closingDate), shortDate(dates.dueDate))}
      </p>
      <div className="statement__head">
        <p className="stat__amount num" aria-label={`${label}: ${money(summary.totalCents)}`}>
          <Money cents={summary.totalCents} />
        </p>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </div>
      {summary.paidCents > 0 && summary.remainingCents > 0 && (
        <p className="card__note tone-neutral num">
          {text.paidOf(money(summary.paidCents), money(summary.remainingCents))}
        </p>
      )}
      <ButtonGroup className="statement__actions" fill>
        <Button variant="secondary" onClick={onReconcile}>
          {text.reconcile}
        </Button>
        {summary.remainingCents > 0 && (
          <Button variant="secondary" onClick={onPay}>
            {text.pay}
          </Button>
        )}
      </ButtonGroup>
    </div>
  )
}

// ---------------------------------------------------------------------------

type StatementReconcileSheetProps = {
  invoiceMonth: Month
  /** What the app has on the statement now. */
  recordedCents: number
  busy?: boolean
  error?: string | null
  onSave: (realCents: number) => void
  onClose: () => void
}

/** "Informar fatura real": the difference becomes "não identificado no cartão" (ADR-009). */
export function StatementReconcileSheet({ invoiceMonth, recordedCents, busy = false, error, onSave, onClose }: StatementReconcileSheetProps) {
  const money = useMoneyText()
  const [real, setReal] = useState(0)
  const title = text.reconcileTitle(monthLabel(invoiceMonth))
  // Shown from the user's side: positive = the real statement is higher.
  const difference = -statementAdjustment(recordedCents, real)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave(real)
  }

  return (
    <BottomSheet open title={title} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <p className="t-body tone-neutral num">{text.recorded(money(recordedCents))}</p>
        <AmountInput label={text.real} value={real} onChange={setReal} autoFocus />
        <p className={difference === 0 ? 't-body tone-ok' : 't-body tone-estimated'} aria-live="polite">
          {difference === 0 ? `✓ ${text.matches}` : text.difference(money(difference))}
        </p>
        <SaveError error={error} />
        <Button type="submit" block disabled={busy}>
          {text.confirm}
        </Button>
      </form>
    </BottomSheet>
  )
}

// ---------------------------------------------------------------------------

type PayStatementSheetProps = {
  card: Card
  invoiceMonth: Month
  remainingCents: number
  busy?: boolean
  error?: string | null
  onSave: (amountCents: number) => void
  onClose: () => void
}

/** "Pagar fatura": prefilled with what is left; a smaller amount is a partial payment. */
export function PayStatementSheet({ card, invoiceMonth, remainingCents, busy = false, error, onSave, onClose }: PayStatementSheetProps) {
  const money = useMoneyText()
  const [amount, setAmount] = useState(remainingCents)
  const [amountError, setAmountError] = useState<string>()
  const title = text.payTitle(card.name, monthLabel(invoiceMonth))

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const bad =
      amount <= 0 ? text.errors.amount : amount > remainingCents ? text.payOver(money(remainingCents)) : undefined
    setAmountError(bad)
    if (!bad) onSave(amount)
  }

  return (
    <BottomSheet open title={title} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <p className="movement-note">{text.payHelp}</p>
        <div>
          <AmountInput label={text.payAmount} value={amount} onChange={setAmount} />
          <FieldError error={amountError} />
        </div>
        <SaveError error={error} />
        <Button type="submit" block disabled={busy}>
          {text.pay}
        </Button>
      </form>
    </BottomSheet>
  )
}

// ---------------------------------------------------------------------------

export type PreloadedValues = { invoiceMonth: Month; amountCents: number }

type PreloadedStatementSheetProps = {
  /** Month the form starts on. */
  invoiceMonth: Month
  /** Months offered in the picker. */
  months: readonly Month[]
  /** Months that already have a pre-loaded amount on this card (other than the one edited). */
  taken: readonly Month[]
  /** Present when editing: the current amount (positive cents); also offers "Excluir". */
  amountCents?: number
  busy?: boolean
  error?: string | null
  onSave: (values: PreloadedValues) => void
  onDelete?: () => void
  onClose: () => void
}

/**
 * "Faturas já existentes": a statement known only by its total (ADR-008), one per card and
 * month; purchases logged in the app add to it.
 */
export function PreloadedStatementSheet({
  invoiceMonth,
  months,
  taken,
  amountCents,
  busy = false,
  error,
  onSave,
  onDelete,
  onClose,
}: PreloadedStatementSheetProps) {
  const editing = amountCents !== undefined
  const [month, setMonth] = useState(invoiceMonth)
  const [amount, setAmount] = useState(amountCents ?? 0)
  const [errors, setErrors] = useState<{ month?: string; amount?: string }>({})
  const title = editing ? text.preloadEdit : text.preloadNew
  const options = [...new Set([...months, invoiceMonth])].sort(compareMonths)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const found = {
      month: taken.includes(month) ? text.errors.monthTaken : undefined,
      amount: amount <= 0 ? text.errors.amount : undefined,
    }
    setErrors(found)
    if (!found.month && !found.amount) onSave({ invoiceMonth: month, amountCents: amount })
  }

  return (
    <BottomSheet open title={title} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <p className="field__help">{text.preloadHelp}</p>
        <Field label={text.preloadMonth} help={text.preloadMonthHelp} error={errors.month}>
          {(control) => (
            <select {...control} className="input" value={month} onChange={(event) => setMonth(event.target.value)}>
              {options.map((option) => (
                <option key={option} value={option}>
                  {monthLabel(option)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div>
          <AmountInput label={text.preloadAmount} value={amount} onChange={setAmount} />
          <FieldError error={errors.amount} />
        </div>
        <SaveError error={error} />
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
        {editing && onDelete && <ConfirmDelete message={text.preloadDelete} busy={busy} onConfirm={onDelete} />}
      </form>
    </BottomSheet>
  )
}

// ---------------------------------------------------------------------------

type CardPurchaseSheetProps = {
  /** The purchase's card, for the statement preview under the date. */
  card: Card
  purchase: CardPurchase
  busy?: boolean
  error?: string | null
  onSave: (input: CardPurchaseInput) => void
  onDelete: () => void
  onClose: () => void
}

/** A card purchase opened from its statement: edits or deletes every installment at once. */
export function CardPurchaseSheet({ card, purchase, busy = false, error, onSave, onDelete, onClose }: CardPurchaseSheetProps) {
  const [amount, setAmount] = useState(purchase.totalCents)
  const [installments, setInstallments] = useState(purchase.installments)
  const [categoryId, setCategoryId] = useState(purchase.categoryId)
  const [description, setDescription] = useState(purchase.description ?? '')
  const [date, setDate] = useState(purchase.date)
  // undefined = loading; null = failed
  const [categories, setCategories] = useState<Category[] | null | undefined>(undefined)
  const [errors, setErrors] = useState<{ amount?: string; installments?: string; category?: string; date?: string }>({})

  useEffect(() => {
    let active = true
    listCategories({ includeArchived: true }).then(
      // An archived category stays selectable only for the purchase that already uses it.
      (list) => active && setCategories(list.filter((item) => !item.archived || item.id === purchase.categoryId)),
      () => active && setCategories(null),
    )
    return () => {
      active = false
    }
  }, [purchase.categoryId])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const category = categories?.find((item) => item.id === categoryId)
    const found = {
      amount: amount <= 0 ? text.errors.amount : undefined,
      installments: installments < 1 ? text.errors.installments : amount > 0 && amount < installments ? text.errors.split : undefined,
      category: category ? undefined : text.errors.category,
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? undefined : text.errors.date,
    }
    setErrors(found)
    if (found.amount || found.installments || found.category || found.date || !category) return
    // As in "+ Gasto", no description shows the category; one that was only the old category's
    // name follows the new one.
    const oldName = categories?.find((item) => item.id === purchase.categoryId)?.name
    const trimmed = description.trim()
    const followsCategory = !trimmed || (trimmed === oldName && category.id !== purchase.categoryId)
    onSave({
      amountCents: amount,
      installments,
      categoryId: category.id,
      description: followsCategory ? category.name : trimmed,
      date,
    })
  }

  let chips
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

  return (
    <BottomSheet open title={text.editPurchase} onClose={onClose} action={<CancelButton onClose={onClose} />}>
      <form className="item-form" aria-label={text.editPurchase} noValidate onSubmit={handleSubmit}>
        <div>
          <AmountInput label={text.total} value={amount} onChange={setAmount} />
          <FieldError error={errors.amount} />
        </div>
        <div>
          <InstallmentPicker value={installments} onChange={setInstallments} totalCents={amount} />
          <FieldError error={errors.installments} />
        </div>
        <div>
          <p className="field__label" aria-hidden="true">
            {text.category}
          </p>
          {chips}
          <FieldError error={errors.category} />
        </div>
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
        <Field label={text.date} help={text.dateHelp} error={errors.date}>
          {(control) => (
            <input {...control} className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          )}
        </Field>
        <StatementPreview card={card} date={date} totalCents={amount} installments={installments} />
        <SaveError error={error} />
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
        <ConfirmDelete message={text.deletePurchase(purchase.installments)} busy={busy} onConfirm={onDelete} />
      </form>
    </BottomSheet>
  )
}


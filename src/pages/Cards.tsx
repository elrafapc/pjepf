// A card's statements (SCREENS.md §4 Cartões detail, T12): timeline of upcoming statements with
// the installments already committed, the selected statement's purchases, "Informar fatura real"
// and "Pagar fatura". A purchase opens to be edited or deleted as a whole (ADR-022).
// T12 follow-up: "Editar cartão" (delete, or archive when it has history) and "Faturas já
// existentes" (pre-loaded amounts, one per month, summed into that month's statement).

import { cardOwedMessage } from '../components/cardOwedMessage.ts'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  CardEditButton,
  CardFormSheet,
  CardPurchaseSheet,
  PayStatementSheet,
  PreloadedStatementSheet,
  StatementPanel,
  StatementReconcileSheet,
} from '../components/CardSheets.tsx'
import { useAuthorLabel } from '../components/authors.ts'
import { QuickExpense } from '../components/QuickExpense.tsx'
import { TransactionList } from '../components/TransactionList.tsx'
import { TransactionSheet } from '../components/TransactionSheet.tsx'
import { useOpenRequest } from '../components/useOpenRequest.ts'
import { NoCheckingAccountError, requireCheckingAccount } from '../data/accounts.ts'
import {
  createPreloadedStatement,
  deleteCardPurchase,
  deletePreloadedStatement,
  getCard,
  getCardPurchase,
  payStatement,
  PreloadedStatementExistsError,
  reconcileStatement,
  removeCard,
  CardStillOwedError,
  updateCard,
  updateCardPurchase,
  updatePreloadedStatement,
  type Card,
  type CardPurchase,
} from '../data/cards.ts'
import {
  deleteManualTransaction,
  listTransactions,
  localDate,
  updateManualTransaction,
  type Transaction,
} from '../data/transactions.ts'
import { openInvoiceMonth, statementDates, statementSummary, timelineMonths } from '../domain/installments.ts'
import { addMonths, compareMonths, isMonth, monthLabel, type Month } from '../domain/month.ts'
import { useCrumbName } from '../ui/breadcrumbContext.ts'
import { Button } from '../ui/Button.tsx'
import { Card as CardBox } from '../ui/Card.tsx'
import { Chip } from '../ui/Chip.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { ChevronLeftIcon, PlusIcon } from '../ui/icons.tsx'

const text = {
  back: 'Contas',
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar o cartão.',
  retry: 'Tentar de novo',
  saveError: 'Não foi possível salvar. Tente novamente.',
  noChecking: 'Cadastre a conta corrente em Contas para pagar a fatura.',
  days: (closing: number, due: number) => `Fecha dia ${closing} · vence dia ${due}`,
  statements: 'Faturas',
  chip: (month: string, amount: string) => `${month} · ${amount}`,
  entries: (month: string) => `Lançamentos da fatura de ${month}`,
  noEntries: 'Nenhum lançamento nesta fatura.',
  monthTaken: 'Este cartão já tem uma fatura lançada neste mês. Edite a que existe.',
  archived: 'Cartão arquivado: não aparece em Contas nem no "+ Gasto". O histórico continua aqui.',
  outOfUse: 'Cartão fora de uso: não entra no "+ Gasto". Para voltar a usar, toque em "Editar".',
  preloaded: 'Faturas já existentes',
  preloadedHelp: 'Parcelas de compras de antes do app, pelo total de cada fatura. Compras novas somam a elas.',
  noPreloaded: 'Nenhuma fatura já existente.',
  addPreloaded: 'Adicionar fatura',
  addPurchase: 'Lançar compra',
  preloadedRow: (month: string) => `Fatura de ${month}`,
  editPreloaded: (month: string, amount: string) => `Editar fatura já existente de ${month}, ${amount}`,
}

/** Months offered when adding a pre-loaded amount: a year back and a year ahead of the open statement. */
const PRELOAD_MONTHS_AROUND = 12

type Sheet =
  | { kind: 'reconcile' }
  | { kind: 'pay' }
  | { kind: 'new-purchase' }
  | { kind: 'edit-card' }
  | { kind: 'preload'; transaction?: Transaction }
  | { kind: 'purchase'; purchase: CardPurchase }
  | { kind: 'transaction'; transaction: Transaction }

type Data = { card: Card; transactions: Transaction[] }

/** "?fatura=2026-12" (from the Mês screen) → "2026-12-01". */
function monthFromParam(param: string | null): Month | null {
  const month = `${param ?? ''}-01`
  return isMonth(month) ? month : null
}

/**
 * The statement shown first: the oldest closed one still to pay (usually last month's), else
 * the open one.
 */
function defaultMonth(data: Data, months: Month[], today: string, open: Month): Month {
  return (
    months.find((month) => {
      const summary = statementSummary(data.transactions, month)
      return summary.remainingCents > 0 && today >= statementDates(month, data.card).closingDate
    }) ?? open
  )
}

export default function Cards() {
  const money = useMoneyText()
  const authorLabel = useAuthorLabel()
  const { id = '' } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  // undefined = loading; null = failed
  const [data, setData] = useState<Data | null | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const [selected, setSelected] = useState<Month | null>(() => monthFromParam(searchParams.get('fatura')))
  const [picked, setSheet] = useState<Sheet | null>(null)
  const { request, done } = useOpenRequest()
  // "?abrir=fatura": the "Lance sua fatura" hint.
  const sheet: Sheet | null = picked ?? (request === 'fatura' && data && !data.card.archived ? { kind: 'preload' } : null)
  useCrumbName(data?.card.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)

  useEffect(() => {
    let active = true
    Promise.all([getCard(id), listTransactions({ accountId: id })]).then(
      ([card, transactions]) => active && setData({ card, transactions }),
      () => active && setData(null),
    )
    return () => {
      active = false
    }
  }, [id, version])

  const reload = () => setVersion((value) => value + 1)

  function open(next: Sheet) {
    setError(null)
    setSheet(next)
  }

  function close() {
    setSheet(null)
    done()
  }

  /** Runs one save at a time; closes the sheet and reloads when it worked. */
  async function run(action: () => Promise<unknown>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      close()
      reload()
    } catch (failure) {
      if (failure instanceof CardStillOwedError) setError(cardOwedMessage(failure.pending, money))
      else if (failure instanceof NoCheckingAccountError) setError(text.noChecking)
      else if (failure instanceof PreloadedStatementExistsError) setError(text.monthTaken)
      else setError(text.saveError)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  async function openPurchase(transaction: Transaction) {
    if (!transaction.purchaseGroup) return
    try {
      open({ kind: 'purchase', purchase: await getCardPurchase(transaction.purchaseGroup) })
    } catch {
      setError(text.saveError)
    }
  }

  const back = (
    <Link to="/contas" className="back-link">
      <ChevronLeftIcon size={20} />
      {text.back}
    </Link>
  )

  if (data === null) {
    return (
      <div className="month-screen">
        {back}
        <div role="alert" className="month-screen">
          <p className="t-body">{text.loadError}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setData(undefined)
              reload()
            }}
          >
            {text.retry}
          </Button>
        </div>
      </div>
    )
  }
  if (data === undefined) {
    return (
      <div className="month-screen">
        {back}
        <p className="t-body tone-neutral">{text.loading}</p>
      </div>
    )
  }

  const { card, transactions } = data
  const today = localDate()
  const openMonth = openInvoiceMonth(today, card)
  const months = timelineMonths(transactions, openMonth)
  const month = selected ?? defaultMonth(data, months, today, openMonth)
  const shown = months.includes(month) ? months : [...months, month].sort()
  const summary = statementSummary(transactions, month)
  const entries = transactions.filter((transaction) => transaction.invoiceMonth === month)
  const label = monthLabel(month)
  const preloaded = transactions
    .filter((transaction) => transaction.type === 'preloaded_statement' && transaction.invoiceMonth !== null)
    .sort((a, b) => compareMonths(a.invoiceMonth ?? '', b.invoiceMonth ?? ''))
  const preloadMonths = Array.from({ length: PRELOAD_MONTHS_AROUND * 2 + 1 }, (_, index) =>
    addMonths(openMonth, index - PRELOAD_MONTHS_AROUND),
  )

  function select(transaction: Transaction) {
    if (transaction.purchaseGroup) void openPurchase(transaction)
    else if (transaction.type === 'preloaded_statement') open({ kind: 'preload', transaction })
    else open({ kind: 'transaction', transaction })
  }

  return (
    <div className="month-screen">
      {back}
      <div>
        <div className="card-title-row">
          <h1 className="t-title">{card.name}</h1>
          {!card.archived && <CardEditButton card={card} onClick={() => open({ kind: 'edit-card' })} />}
        </div>
        <p className="t-caption tone-neutral">
          {card.bank ? `${card.bank} · ` : ''}
          {text.days(card.closingDay, card.dueDay)}
        </p>
        {card.archived && <p className="card__note tone-neutral">{text.archived}</p>}
        {!card.archived && card.inUse === false && <p className="card__note tone-neutral">{text.outOfUse}</p>}
      </div>

      {!card.archived && card.inUse !== false && (
        <Button variant="secondary" onClick={() => open({ kind: 'new-purchase' })}>
          <PlusIcon size={20} />
          {text.addPurchase}
        </Button>
      )}

      <section className="block" aria-label={text.statements}>
        <h2 className="block__title">{text.statements}</h2>
        <div role="group" aria-label={text.statements} className="chip-row">
          {shown.map((item) => (
            <Chip key={item} selected={item === month} onClick={() => setSelected(item)}>
              <span className="num">
                {text.chip(monthLabel(item), money(statementSummary(transactions, item).totalCents))}
              </span>
            </Chip>
          ))}
        </div>
      </section>

      <CardBox>
        <StatementPanel
          card={card}
          summary={summary}
          today={today}
          onReconcile={() => open({ kind: 'reconcile' })}
          onPay={() => open({ kind: 'pay' })}
        />
        <h3 className="block__title account-card__subtitle">{text.entries(label)}</h3>
        {error && !sheet && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        {entries.length === 0 ? (
          <p className="card__empty">{text.noEntries}</p>
        ) : (
          <TransactionList
            transactions={entries}
            accountType="card"
            label={text.entries(label)}
            onSelect={select}
          />
        )}
      </CardBox>

      <CardBox title={text.preloaded}>
        <p className="card__note tone-neutral">{text.preloadedHelp}</p>
        {preloaded.length === 0 ? (
          <p className="card__empty">{text.noPreloaded}</p>
        ) : (
          <ul className="tx-list" aria-label={text.preloaded}>
            {preloaded.map((transaction) => {
              const rowMonth = monthLabel(transaction.invoiceMonth ?? '')
              const amount = money(-transaction.amountCents)
              const author = authorLabel(transaction.createdBy)
              return (
                <li key={transaction.id} className="tx-row tx-row--action">
                  <button
                    type="button"
                    className="tx-row__open"
                    aria-label={text.editPreloaded(rowMonth, amount)}
                    onClick={() => open({ kind: 'preload', transaction })}
                  >
                    <div className="tx-row__body">
                      <span className="tx-row__name">{text.preloadedRow(rowMonth)}</span>
                      {author && <span className="tx-row__meta">{author}</span>}
                    </div>
                    <span className="tx-row__amount num">{amount}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {!card.archived && (
          <Button variant="ghost" onClick={() => open({ kind: 'preload' })}>
            <PlusIcon size={20} />
            {text.addPreloaded}
          </Button>
        )}
      </CardBox>

      {sheet?.kind === 'new-purchase' && (
        <QuickExpense open initialCardId={card.id} onClose={close} onSaved={reload} />
      )}
      {sheet?.kind === 'reconcile' && (
        <StatementReconcileSheet
          invoiceMonth={month}
          recordedCents={summary.totalCents}
          busy={busy}
          error={error}
          onSave={(real) => void run(() => reconcileStatement(card, month, real))}
          onClose={close}
        />
      )}
      {sheet?.kind === 'pay' && (
        <PayStatementSheet
          card={card}
          invoiceMonth={month}
          remainingCents={summary.remainingCents}
          busy={busy}
          error={error}
          onSave={(amountCents) =>
            void run(async () => payStatement(await requireCheckingAccount(), card, month, { amountCents }))
          }
          onClose={close}
        />
      )}
      {sheet?.kind === 'preload' && (
        <PreloadedStatementSheet
          invoiceMonth={sheet.transaction?.invoiceMonth ?? month}
          months={preloadMonths}
          taken={preloaded
            .filter((transaction) => transaction.id !== sheet.transaction?.id)
            .map((transaction) => transaction.invoiceMonth ?? '')}
          amountCents={sheet.transaction ? -sheet.transaction.amountCents : undefined}
          busy={busy}
          error={error}
          onSave={(values) => {
            const editing = sheet.transaction
            void run(() =>
              editing
                ? updatePreloadedStatement(card, editing.id, values)
                : createPreloadedStatement(card, values.invoiceMonth, values.amountCents),
            )
          }}
          onDelete={() => {
            const editing = sheet.transaction
            if (editing) void run(() => deletePreloadedStatement(card, editing.id))
          }}
          onClose={close}
        />
      )}
      {sheet?.kind === 'edit-card' && (
        <CardFormSheet
          card={card}
          hasHistory={transactions.length > 0}
          busy={busy}
          error={error}
          onSave={(values) => void run(() => updateCard(card, values))}
          onDelete={() =>
            void run(async () => {
              await removeCard(card)
              navigate('/contas')
            })
          }
          onClose={close}
        />
      )}
      {sheet?.kind === 'purchase' && (
        <CardPurchaseSheet
          card={card}
          purchase={sheet.purchase}
          busy={busy}
          error={error}
          onSave={(input) => void run(() => updateCardPurchase(card, sheet.purchase.purchaseGroup, input))}
          onDelete={() => void run(() => deleteCardPurchase(sheet.purchase.purchaseGroup))}
          onClose={close}
        />
      )}
      {sheet?.kind === 'transaction' && (
        <TransactionSheet
          transaction={sheet.transaction}
          accountType="card"
          busy={busy}
          error={error}
          onSave={(edit) => void run(() => updateManualTransaction(sheet.transaction.id, edit))}
          onDelete={() => void run(() => deleteManualTransaction(sheet.transaction.id))}
          onClose={close}
        />
      )}
    </div>
  )
}

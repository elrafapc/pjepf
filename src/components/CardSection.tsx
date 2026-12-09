// Mês → Cartões (SCREENS.md §2, T12): each card's statement due this month (ADR-008: a statement
// counts in its due month), its total, paid status, "Informar fatura real" and "Pagar fatura".

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { NoCheckingAccountError, requireCheckingAccount } from '../data/accounts.ts'
import {
  listCards,
  listStatementTransactions,
  payStatement,
  reconcileStatement,
  removeCard,
  updateCard,
  type Card,
} from '../data/cards.ts'
import { listTransactions, localDate, type Transaction } from '../data/transactions.ts'
import { statementSummary } from '../domain/installments.ts'
import { monthLabel, type Month } from '../domain/month.ts'
import { Button } from '../ui/Button.tsx'
import { Card as CardBox } from '../ui/Card.tsx'
import { Money } from '../ui/Money.tsx'
import { PlusIcon } from '../ui/icons.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { CardEditButton, CardFormSheet, PayStatementSheet, StatementPanel, StatementReconcileSheet } from './CardSheets.tsx'
import { QuickExpense } from './QuickExpense.tsx'

const text = {
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar os cartões.',
  retry: 'Tentar de novo',
  saveError: 'Não foi possível salvar. Tente novamente.',
  noChecking: 'Cadastre a conta corrente em Contas para pagar a fatura.',
  noCards: 'Nenhum cartão ainda.',
  createCard: 'Cadastrar em Contas',
  total: (month: string) => `Faturas de ${month}`,
  remaining: 'Falta pagar',
  allPaid: 'Tudo pago',
  openCard: (name: string) => `Ver compras de ${name}`,
  openCardLabel: 'Ver compras',
  addPurchase: 'Lançar compra',
  addPurchaseTo: (name: string) => `Lançar compra em ${name}`,
}

type Data = { cards: Card[]; transactions: Transaction[] }

type Sheet = { kind: 'reconcile' | 'pay' | 'purchase'; card: Card } | { kind: 'edit'; card: Card; hasHistory: boolean }

type CardSectionProps = {
  month: Month
  /** Called after a save, so the rest of the month can refresh. */
  onChanged?: () => void
}

export default function CardSection({ month, onChanged }: CardSectionProps) {
  const money = useMoneyText()
  // undefined = loading; null = failed
  const [loaded, setLoaded] = useState<{ month: Month; data: Data | null } | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)

  useEffect(() => {
    let active = true
    Promise.all([listCards(), listStatementTransactions(month)]).then(
      ([cards, transactions]) => active && setLoaded({ month, data: { cards, transactions } }),
      () => active && setLoaded({ month, data: null }),
    )
    return () => {
      active = false
    }
  }, [month, version])

  const reload = () => setVersion((value) => value + 1)

  async function run(action: () => Promise<unknown>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      setSheet(null)
      reload()
      onChanged?.()
    } catch (failure) {
      setError(failure instanceof NoCheckingAccountError ? text.noChecking : text.saveError)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  /** Opens the card form; "Excluir" needs to know whether the card has any transaction at all. */
  async function openEdit(card: Card) {
    setError(null)
    // When the history cannot be read, assume there is some: the sheet then says it archives.
    const hasHistory = await listTransactions({ accountId: card.id }).then(
      (transactions) => transactions.length > 0,
      () => true,
    )
    setSheet({ kind: 'edit', card, hasHistory })
  }

  const data = loaded?.month === month ? loaded.data : undefined
  if (data === undefined) return <p className="t-body tone-neutral">{text.loading}</p>
  if (data === null) {
    return (
      <div role="alert" className="month-screen">
        <p className="t-body">{text.loadError}</p>
        <Button
          variant="secondary"
          onClick={() => {
            setLoaded(undefined)
            reload()
          }}
        >
          {text.retry}
        </Button>
      </div>
    )
  }
  if (data.cards.length === 0) {
    return (
      <CardBox>
        <p className="card__empty">{text.noCards}</p>
        <Link to="/contas" className="btn btn--secondary">
          {text.createCard}
        </Link>
      </CardBox>
    )
  }

  const today = localDate()
  const statements = data.cards.map((card) => ({
    card,
    summary: statementSummary(
      data.transactions.filter((transaction) => transaction.accountId === card.id),
      month,
    ),
  }))
  const total = statements.reduce((sum, { summary }) => sum + summary.totalCents, 0)
  const remaining = statements.reduce((sum, { summary }) => sum + summary.remainingCents, 0)
  const selected = sheet ? statements.find(({ card }) => card.id === sheet.card.id) : undefined

  return (
    <div className="month-screen">
      <div className="summary-card" role="group" aria-label={text.total(monthLabel(month))}>
        <div>
          <p className="summary-card__label">{text.total(monthLabel(month))}</p>
          <p className="summary-card__amount" aria-label={`${text.total(monthLabel(month))}: ${money(total)}`}>
            <Money cents={total} />
          </p>
        </div>
        <div>
          <p className="summary-card__label">{text.remaining}</p>
          <p className="summary-card__amount" aria-label={`${text.remaining}: ${money(remaining)}`}>
            {remaining > 0 ? money(remaining) : `✓ ${text.allPaid}`}
          </p>
        </div>
      </div>
      {statements.map(({ card, summary }) => (
        <CardBox
          key={card.id}
          title={card.name}
          aside={
            <>
              {card.bank && <span>{card.bank}</span>}
              <CardEditButton card={card} onClick={() => void openEdit(card)} />
            </>
          }
        >
          <StatementPanel
            card={card}
            summary={summary}
            today={today}
            onReconcile={() => {
              setError(null)
              setSheet({ kind: 'reconcile', card })
            }}
            onPay={() => {
              setError(null)
              setSheet({ kind: 'pay', card })
            }}
          />
          <Button
            variant="secondary"
            aria-label={text.addPurchaseTo(card.name)}
            onClick={() => setSheet({ kind: 'purchase', card })}
          >
            <PlusIcon size={20} />
            {text.addPurchase}
          </Button>
          <Link
            to={`/contas/cartoes/${card.id}?fatura=${month.slice(0, 7)}`}
            className="btn btn--ghost"
            aria-label={text.openCard(card.name)}
          >
            {text.openCardLabel}
          </Link>
        </CardBox>
      ))}

      {sheet?.kind === 'purchase' && (
        <QuickExpense
          open
          initialCardId={sheet.card.id}
          onClose={() => setSheet(null)}
          onSaved={() => {
            reload()
            onChanged?.()
          }}
        />
      )}
      {sheet?.kind === 'edit' && (
        <CardFormSheet
          card={sheet.card}
          hasHistory={sheet.hasHistory}
          busy={busy}
          error={error}
          onSave={(values) => void run(() => updateCard(sheet.card, values))}
          onDelete={() => void run(() => removeCard(sheet.card))}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'reconcile' && selected && (
        <StatementReconcileSheet
          invoiceMonth={month}
          recordedCents={selected.summary.totalCents}
          busy={busy}
          error={error}
          onSave={(real) => void run(() => reconcileStatement(sheet.card, month, real))}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'pay' && selected && (
        <PayStatementSheet
          card={sheet.card}
          invoiceMonth={month}
          remainingCents={selected.summary.remainingCents}
          busy={busy}
          error={error}
          onSave={(amountCents) =>
            void run(async () => payStatement(await requireCheckingAccount(), sheet.card, month, { amountCents }))
          }
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  )
}

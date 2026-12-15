import type { AccountType } from '../data/types.ts'
import type { Transaction } from '../data/transactions.ts'
import { transactionOrigin } from '../domain/balances.ts'
import { Badge } from '../ui/Badge.tsx'
import { Money } from '../ui/Money.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { AuthorNote } from './AuthorNote.tsx'

const text = {
  income: 'Entrada',
  expense: 'Saída',
  deposit: 'Depósito',
  transferOut: 'Transferência enviada',
  transferIn: 'Transferência recebida',
  yield: 'Rendimento',
  loss: 'Ajuste negativo (perda ou taxa)',
  withdrawal: 'Resgate',
  unidentified: 'Não identificado',
  statement: 'Parcelas anteriores',
  statementPayment: 'Pagamento da fatura',
  unidentifiedCard: 'Não identificado no cartão',
  installment: (number: number, count: number) => `parcela ${number}/${count}`,
  edit: (title: string) => `Editar ${title}`,
  view: (title: string) => `Ver ${title}`,
}

/** "2026-12-08" → "08/12". */
function shortDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`
}

/** Row title: the description for plan income and spending, otherwise what the movement is. */
function labelFor(transaction: Transaction, accountType: AccountType): string {
  switch (transaction.type) {
    case 'income':
      return transaction.description ?? text.income
    case 'expense':
      return transaction.description ?? text.expense
    case 'transfer':
      if (accountType === 'card') return text.statementPayment
      if (accountType === 'savings' && transaction.amountCents > 0) return text.deposit
      return transaction.amountCents < 0 ? text.transferOut : text.transferIn
    case 'yield':
      return transaction.amountCents < 0 ? text.loss : text.yield
    case 'withdrawal':
      return text.withdrawal
    case 'adjustment':
      return accountType === 'card' ? text.unidentifiedCard : text.unidentified
    case 'preloaded_statement':
      return text.statement
  }
}

type TransactionListProps = {
  transactions: readonly Transaction[]
  accountType: AccountType
  /** Accessible name of the list, e.g. "Extrato de dez/2026". */
  label: string
  /**
   * When given, daily expenses, adjustments, card purchases and plan transactions open on tap
   * (T11a, T12); transfers, yields and withdrawals stay plain rows.
   */
  onSelect?: (transaction: Transaction) => void
}

/**
 * An account statement, newest first. A savings withdrawal is highlighted in clay with a
 * "Resgate" badge and its reason; an adjustment carries the "Não identificado" badge (ADR-009).
 */
export function TransactionList({ transactions, accountType, label, onSelect }: TransactionListProps) {
  const money = useMoneyText()
  return (
    <ul className="tx-list" aria-label={label}>
      {transactions.map((transaction) => {
        const title = labelFor(transaction, accountType)
        const note = transaction.description && transaction.description !== title ? transaction.description : null
        const withdrawal = transaction.type === 'withdrawal'
        const origin = transactionOrigin(transaction)
        const content = (
          <>
            <div className="tx-row__body">
              <span className="tx-row__name">{title}</span>
              <span className="tx-row__meta">
                {shortDate(transaction.date)}
                {transaction.installmentCount !== null && transaction.installmentCount > 1 && (
                  <span>· {text.installment(transaction.installmentNumber ?? 1, transaction.installmentCount)}</span>
                )}
                {note && <span className="tx-row__note">· {note}</span>}
                <AuthorNote createdBy={transaction.createdBy} />
                {withdrawal && <Badge tone="alert">{text.withdrawal}</Badge>}
                {transaction.type === 'adjustment' && <Badge tone="estimated">{text.unidentified}</Badge>}
              </span>
            </div>
            <span className="tx-row__amount num"><Money cents={transaction.amountCents} /></span>
          </>
        )
        const rowClass = withdrawal ? 'tx-row tx-row--alert' : 'tx-row'
        if (!onSelect || origin === 'other') {
          return (
            <li key={transaction.id} className={rowClass}>
              {content}
            </li>
          )
        }
        return (
          <li key={transaction.id} className={`${rowClass} tx-row--action`}>
            <button
              type="button"
              className="tx-row__open"
              aria-label={`${origin === 'manual' || origin === 'purchase' ? text.edit(title) : text.view(title)}, ${money(transaction.amountCents)}`}
              onClick={() => onSelect(transaction)}
            >
              {content}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

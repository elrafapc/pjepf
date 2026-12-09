import type { AccountType } from '../data/types.ts'
import type { Transaction } from '../data/transactions.ts'
import { Badge } from '../ui/Badge.tsx'
import { formatAmount } from '../ui/format.ts'

const text = {
  income: 'Entrada',
  expense: 'Saída',
  deposit: 'Depósito',
  transferOut: 'Transferência enviada',
  transferIn: 'Transferência recebida',
  yield: 'Rendimento',
  withdrawal: 'Resgate',
  unidentified: 'Não identificado',
  statement: 'Fatura',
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
      if (accountType === 'savings' && transaction.amountCents > 0) return text.deposit
      return transaction.amountCents < 0 ? text.transferOut : text.transferIn
    case 'yield':
      return text.yield
    case 'withdrawal':
      return text.withdrawal
    case 'adjustment':
      return text.unidentified
    case 'preloaded_statement':
      return text.statement
  }
}

type TransactionListProps = {
  transactions: readonly Transaction[]
  accountType: AccountType
  /** Accessible name of the list, e.g. "Extrato de dez/2026". */
  label: string
}

/**
 * An account statement, newest first. A savings withdrawal is highlighted in clay with a
 * "Resgate" badge and its reason; an adjustment carries the "Não identificado" badge (ADR-009).
 */
export function TransactionList({ transactions, accountType, label }: TransactionListProps) {
  return (
    <ul className="tx-list" aria-label={label}>
      {transactions.map((transaction) => {
        const title = labelFor(transaction, accountType)
        const note = transaction.description && transaction.description !== title ? transaction.description : null
        const withdrawal = transaction.type === 'withdrawal'
        return (
          <li key={transaction.id} className={withdrawal ? 'tx-row tx-row--alert' : 'tx-row'}>
            <div className="tx-row__body">
              <span className="tx-row__name">{title}</span>
              <span className="tx-row__meta">
                {shortDate(transaction.date)}
                {note && <span className="tx-row__note">· {note}</span>}
                {withdrawal && <Badge tone="alert">{text.withdrawal}</Badge>}
                {transaction.type === 'adjustment' && <Badge tone="estimated">{text.unidentified}</Badge>}
              </span>
            </div>
            <span className="tx-row__amount num">{formatAmount(transaction.amountCents)}</span>
          </li>
        )
      })}
    </ul>
  )
}

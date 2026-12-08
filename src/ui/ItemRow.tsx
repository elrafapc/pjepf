import type { ReactNode } from 'react'
import { formatAmount } from './format.ts'
import { CheckIcon } from './icons.tsx'

export type ItemStatus = 'paid' | 'pending'

type ItemRowProps = {
  name: string
  /** Cents. */
  amount: number
  badge?: ReactNode
  /** Small caption under the name, e.g. "Fixa · dia 10". */
  meta?: ReactNode
  status: ItemStatus
  /** Accessible name of the toggle; default "Pago: <name>" (income uses "Recebido: <name>"). */
  toggleLabel?: string
  onToggle: () => void
  onEditAmount: () => void
}

const text = {
  toggle: (name: string) => `Pago: ${name}`,
  edit: (name: string) => `Editar valor de ${name}`,
  pending: 'Pendente',
}

/** Paid = ✓ and muted amount; pending = brass dot. Never color alone. */
export function ItemRow({ name, amount, badge, meta, status, toggleLabel, onToggle, onEditAmount }: ItemRowProps) {
  const paid = status === 'paid'
  return (
    <li className={paid ? 'item-row item-row--paid' : 'item-row'}>
      <button
        type="button"
        role="checkbox"
        aria-checked={paid}
        aria-label={toggleLabel ?? text.toggle(name)}
        className="item-row__toggle"
        onClick={onToggle}
      >
        <span className="item-row__check">{paid && <CheckIcon size={16} />}</span>
      </button>
      <div className="item-row__body">
        <span className="item-row__name">{name}</span>
        {(badge || meta || !paid) && (
          <span className="item-row__meta">
            {!paid && (
              <>
                <span className="item-row__dot" aria-hidden="true" />
                <span className="visually-hidden">{text.pending}</span>
              </>
            )}
            {meta}
            {badge}
          </span>
        )}
      </div>
      <button type="button" className="item-row__amount" aria-label={text.edit(name)} onClick={onEditAmount}>
        {formatAmount(amount)}
      </button>
    </li>
  )
}

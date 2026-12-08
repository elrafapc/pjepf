import { useState } from 'react'
import { AmountInput } from './AmountInput.tsx'
import { BottomSheet } from './BottomSheet.tsx'
import { Button } from './Button.tsx'
import { Chip } from './Chip.tsx'

/** month = only this month; from_month = this month on; end_from_month = item stops from this month on. */
export type EditScope = 'month' | 'from_month' | 'end_from_month'

export type EditableItem = {
  name: string
  /** Cents. */
  amount: number
  /** One-off items have no scope choice and cannot be ended. */
  recurring: boolean
}

type EditAmountSheetProps = {
  /** null = closed. */
  item: EditableItem | null
  onSave: (scope: EditScope, amount: number) => void
  onClose: () => void
  /** Error from saving, shown above the button. */
  error?: string | null
}

const text = {
  amount: 'Valor',
  onlyThisMonth: 'Só este mês',
  fromThisMonth: 'A partir deste mês',
  save: 'Salvar',
  end: 'Encerrar a partir deste mês',
  cancel: 'Cancelar',
}

function EditAmountForm({ item, onSave, onClose, error }: { item: EditableItem } & Omit<EditAmountSheetProps, 'item'>) {
  const [amount, setAmount] = useState(item.amount)
  const [scope, setScope] = useState<'month' | 'from_month'>('month')

  return (
    <BottomSheet
      open
      title={item.name}
      onClose={onClose}
      action={
        <Button variant="ghost" onClick={onClose}>
          {text.cancel}
        </Button>
      }
    >
      <div className="edit-amount">
        <AmountInput label={text.amount} value={amount} onChange={setAmount} />
        {item.recurring && (
          <div className="chip-row">
            <Chip selected={scope === 'month'} onClick={() => setScope('month')}>
              {text.onlyThisMonth}
            </Chip>
            <Chip selected={scope === 'from_month'} onClick={() => setScope('from_month')}>
              {text.fromThisMonth}
            </Chip>
          </div>
        )}
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <Button block onClick={() => onSave(item.recurring ? scope : 'month', amount)}>
          {text.save}
        </Button>
        {item.recurring && (
          <Button variant="ghost" block className="btn--danger" onClick={() => onSave('end_from_month', amount)}>
            {text.end}
          </Button>
        )}
      </div>
    </BottomSheet>
  )
}

/** Edit an amount for "Só este mês" or "A partir deste mês", or end a recurring item. */
export function EditAmountSheet({ item, onSave, onClose, error }: EditAmountSheetProps) {
  if (!item) return null
  // Keyed so reopening for another item starts from that item's amount.
  return <EditAmountForm key={`${item.name}:${item.amount}`} item={item} onSave={onSave} onClose={onClose} error={error} />
}

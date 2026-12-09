import { useState } from 'react'
import { AmountInput } from './AmountInput.tsx'
import { BottomSheet } from './BottomSheet.tsx'
import { Button } from './Button.tsx'
import { Chip } from './Chip.tsx'
import { ConfirmDelete } from './ConfirmDelete.tsx'
import { Field } from './Field.tsx'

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
  /** name is trimmed and never empty; a recurring item is renamed in every month. */
  onSave: (scope: EditScope, amount: number, name: string) => void
  onClose: () => void
  /** One-offs only: shows "Excluir" with a confirmation saying deleteMessage. */
  onDelete?: () => void
  deleteMessage?: string
  busy?: boolean
  /** Error from saving, shown above the button. */
  error?: string | null
}

const text = {
  name: 'Nome',
  nameHelp: 'O novo nome vale para todos os meses.',
  nameError: 'Informe o nome.',
  deleteMessage: 'O item sai deste mês.',
  amount: 'Valor',
  onlyThisMonth: 'Só este mês',
  fromThisMonth: 'A partir deste mês',
  save: 'Salvar',
  end: 'Encerrar a partir deste mês',
  cancel: 'Cancelar',
}

function EditAmountForm({
  item,
  onSave,
  onClose,
  onDelete,
  deleteMessage = text.deleteMessage,
  busy = false,
  error,
}: { item: EditableItem } & Omit<EditAmountSheetProps, 'item'>) {
  const [amount, setAmount] = useState(item.amount)
  const [name, setName] = useState(item.name)
  const [nameError, setNameError] = useState<string>()
  const [scope, setScope] = useState<'month' | 'from_month'>('month')

  function save(chosen: EditScope) {
    const clean = name.trim()
    if (!clean) {
      setNameError(text.nameError)
      return
    }
    setNameError(undefined)
    onSave(chosen, amount, clean)
  }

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
        <Field label={text.name} help={item.recurring ? text.nameHelp : undefined} error={nameError}>
          {(control) => (
            <input {...control} className="input" autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
          )}
        </Field>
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
        <Button block disabled={busy} onClick={() => save(item.recurring ? scope : 'month')}>
          {text.save}
        </Button>
        {item.recurring && (
          <Button variant="ghost" block className="btn--danger" disabled={busy} onClick={() => save('end_from_month')}>
            {text.end}
          </Button>
        )}
        {!item.recurring && onDelete && <ConfirmDelete message={deleteMessage} busy={busy} onConfirm={onDelete} />}
      </div>
    </BottomSheet>
  )
}

/**
 * Rename an item and edit its amount for "Só este mês" or "A partir deste mês"; end a recurring
 * item, or delete a one-off.
 */
export function EditAmountSheet({ item, ...props }: EditAmountSheetProps) {
  if (!item) return null
  // Keyed so reopening for another item starts from that item's name and amount.
  return <EditAmountForm key={`${item.name}:${item.amount}`} item={item} {...props} />
}

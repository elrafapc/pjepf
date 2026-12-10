import { useState } from 'react'
import { parsePercent, percentNumber } from '../domain/percent.ts'
import { AccentCaption, type MoneyContext } from './AccentCaption.tsx'
import { AmountInput } from './AmountInput.tsx'
import { BottomSheet } from './BottomSheet.tsx'
import { Button } from './Button.tsx'
import { Chip } from './Chip.tsx'
import { ConfirmDelete } from './ConfirmDelete.tsx'
import { Field } from './Field.tsx'
import { Money } from './Money.tsx'

/**
 * month = only this month; from_month = this month on; end_from_month = item stops from this month on.
 * Percent items (ADR-026): percent_from_month = new percent from this month on; skip_month = 0 in
 * this month only; unskip_month = this month follows its base again.
 */
export type EditScope = 'month' | 'from_month' | 'end_from_month' | 'percent_from_month' | 'skip_month' | 'unskip_month'

export type EditableItem = {
  name: string
  /** Cents (for a percent item: this month's computed amount). */
  amount: number
  /** One-off items have no scope choice and cannot be ended. */
  recurring: boolean
  /** Basis points; set = a percent item, edited by percent instead of amount. */
  percent?: number | null
  /** Percent items: how the amount is computed, e.g. "10% da renda pessoal". */
  caption?: string
  /** Percent items: this month is skipped. */
  skipped?: boolean
}

type EditAmountSheetProps = {
  /** null = closed. */
  item: EditableItem | null
  /**
   * name is trimmed and never empty; a recurring item is renamed in every month. value is cents,
   * or basis points for percent_from_month.
   */
  onSave: (scope: EditScope, value: number, name: string) => void
  onClose: () => void
  /** One-offs only: shows "Excluir" with a confirmation saying deleteMessage. */
  onDelete?: () => void
  deleteMessage?: string
  busy?: boolean
  /** Error from saving, shown above the button. */
  error?: string | null
  /** Where the item's money moves. */
  context?: MoneyContext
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
  percent: 'Alterar % a partir deste mês',
  percentHelp: 'Ex.: 10 ou 6,5. Meses anteriores ficam como estão.',
  percentError: 'Informe um percentual entre 0,01 e 100.',
  thisMonth: 'Valor neste mês',
  skipped: 'Pulado este mês',
  skip: 'Pular este mês',
  unskip: 'Voltar a calcular este mês',
}

function EditAmountForm({
  item,
  onSave,
  onClose,
  onDelete,
  deleteMessage = text.deleteMessage,
  busy = false,
  error,
  context,
}: { item: EditableItem } & Omit<EditAmountSheetProps, 'item'>) {
  const [amount, setAmount] = useState(item.amount)
  const [name, setName] = useState(item.name)
  const [nameError, setNameError] = useState<string>()
  const [scope, setScope] = useState<'month' | 'from_month'>('month')
  const isPercent = item.percent != null
  const [percentText, setPercentText] = useState(isPercent ? percentNumber(item.percent!) : '')
  const [percentError, setPercentError] = useState<string>()

  function cleanName(): string | null {
    const clean = name.trim()
    setNameError(clean ? undefined : text.nameError)
    return clean || null
  }

  function save(chosen: EditScope) {
    const clean = cleanName()
    if (clean) onSave(chosen, amount, clean)
  }

  function savePercent() {
    const clean = cleanName()
    const percent = parsePercent(percentText)
    setPercentError(percent === null ? text.percentError : undefined)
    if (clean && percent !== null) onSave('percent_from_month', percent, clean)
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
        {context && <AccentCaption {...context} />}
        <Field label={text.name} help={item.recurring ? text.nameHelp : undefined} error={nameError}>
          {(control) => (
            <input {...control} className="input" autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
          )}
        </Field>
        {isPercent ? (
          <>
            <p className="t-body">
              {text.thisMonth}: <Money cents={item.amount} />
              {item.caption && <span className="t-caption tone-neutral"> · {item.skipped ? text.skipped : item.caption}</span>}
            </p>
            <Field label={text.percent} help={text.percentHelp} error={percentError}>
              {(control) => (
                <input
                  {...control}
                  className="input num"
                  inputMode="decimal"
                  autoComplete="off"
                  value={percentText}
                  onChange={(event) => setPercentText(event.target.value)}
                />
              )}
            </Field>
          </>
        ) : (
          <AmountInput label={text.amount} value={amount} onChange={setAmount} />
        )}
        {item.recurring && !isPercent && (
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
        <Button block disabled={busy} onClick={() => (isPercent ? savePercent() : save(item.recurring ? scope : 'month'))}>
          {text.save}
        </Button>
        {isPercent && (
          <Button variant="secondary" block disabled={busy} onClick={() => save(item.skipped ? 'unskip_month' : 'skip_month')}>
            {item.skipped ? text.unskip : text.skip}
          </Button>
        )}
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
 * item, or delete a one-off. A percent item offers "Alterar % a partir deste mês" and
 * "Pular este mês" instead of an amount.
 */
export function EditAmountSheet({ item, ...props }: EditAmountSheetProps) {
  if (!item) return null
  // Keyed so reopening for another item starts from that item's name and amount.
  return <EditAmountForm key={`${item.name}:${item.amount}:${item.percent ?? ''}`} item={item} {...props} />
}

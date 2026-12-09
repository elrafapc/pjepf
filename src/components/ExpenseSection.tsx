import { useRef, useState } from 'react'
import type { Month } from '../domain/month.ts'
import { isOutflow, outflowGroup, outflowTotals, type OutflowKind } from '../domain/outflows.ts'
import type { MonthItem, OutflowGroup } from '../domain/recurrence.ts'
import { NoCheckingAccountError } from '../data/accounts.ts'
import { deleteOneOff, markDone, markPending } from '../data/monthEntries.ts'
import { createPlanItem, editableItem, itemCaption, saveItemEdit } from './planItemActions.ts'
import { Badge } from '../ui/Badge.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { EditAmountSheet, type EditScope } from '../ui/EditAmountSheet.tsx'
import { formatAmount } from '../ui/format.ts'
import { PlusIcon } from '../ui/icons.tsx'
import { InfoTip } from '../ui/InfoTip.tsx'
import { ItemFormSheet, type ItemFormValues } from '../ui/ItemFormSheet.tsx'
import { ItemRow } from '../ui/ItemRow.tsx'

/** A card of the tab: one budget group (ADR-026); new items get its kind and, for contributions, the group. */
type Group = { group: OutflowGroup; kind: OutflowKind; title: string; newTitle: string; help: string; optional?: boolean }

const GROUPS: Group[] = [
  {
    group: 'fixed',
    kind: 'fixed',
    title: 'Fixas',
    newTitle: 'Nova despesa fixa',
    help: 'Contas que se repetem todo mês (financiamento, escola, energia...).',
  },
  {
    group: 'other',
    kind: 'other_outflow',
    title: 'Outras saídas',
    newTitle: 'Nova saída',
    help: 'Pagamentos fora do dia a dia e dos cartões: dívidas, presentes, imprevistos.',
  },
  {
    group: 'contributions',
    kind: 'other_outflow',
    title: 'Contribuições',
    newTitle: 'Nova contribuição',
    help: 'Doações, dízimo e contribuições. Opcional.',
    // Shown only when the month has items; otherwise a button below the cards adds the first one.
    optional: true,
  },
]

const text = {
  title: 'Saídas',
  summary: 'Resumo das saídas',
  planned: 'Previsto',
  paid: 'Pago',
  empty: 'Nenhum item neste mês.',
  add: 'Adicionar',
  addIn: (title: string) => `Adicionar em ${title}`,
  addContribution: 'Adicionar contribuição',
  recurring: 'Recorrente',
  oneOff: 'Avulso',
  paidNote: (paid: string, toPay: string) => `Pago ${paid} · falta pagar ${toPay}`,
  allPaid: (paid: string) => `Pago ${paid} · tudo pago`,
  saveError: 'Não foi possível salvar. Tente novamente.',
  deletePending: 'O item avulso sai deste mês.',
  deletePaid: 'O item avulso sai deste mês. O pagamento também sai da conta corrente.',
  noChecking: 'Cadastre a conta corrente em Contas para registrar o pagamento.',
}

function itemKey(item: MonthItem): string {
  return item.entryId ?? item.recurringItemId ?? item.name
}

export type ExpenseSectionProps = {
  month: Month
  householdId: string
  items: readonly MonthItem[]
  /** Called after any change, so the month is loaded again. */
  onChanged: () => void
}

/**
 * "Saídas" tab: Fixas, Outras saídas and, when it has items, Contribuições (ADR-026), with planned
 * and paid totals (SCREENS.md §2). Marking an item paid takes it out of the checking account;
 * undo puts it back (ADR-018).
 */
export default function ExpenseSection({ month, householdId, items, onChanged }: ExpenseSectionProps) {
  const [editing, setEditing] = useState<MonthItem | null>(null)
  const [adding, setAdding] = useState<OutflowGroup | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)

  const outflows = items.filter(isOutflow)

  /** Runs one change at a time; true when it worked. */
  async function run(action: () => Promise<unknown>): Promise<boolean> {
    if (running.current) return false
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      onChanged()
      return true
    } catch (failure) {
      setError(failure instanceof NoCheckingAccountError ? text.noChecking : text.saveError)
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  async function saveAmount(item: MonthItem, scope: EditScope, value: number, name: string) {
    const ok = await run(() => saveItemEdit(item, scope, value, name))
    if (ok) setEditing(null)
  }

  async function removeOneOff(item: MonthItem) {
    const entryId = item.entryId
    if (item.recurringItemId !== null || entryId === null) return
    const ok = await run(() => deleteOneOff(entryId))
    if (ok) setEditing(null)
  }

  async function addItem(group: Group, values: ItemFormValues) {
    // Fixas and Outras saídas take their group from the kind; contributions store it.
    const ok = await run(() => createPlanItem(householdId, group.kind, values, group.optional ? group.group : null))
    if (ok) setAdding(null)
  }

  const total = outflowTotals(outflows)
  const sheetOpen = editing !== null || adding !== null
  const addingGroup = GROUPS.find((group) => group.group === adding)
  const itemsOf = (group: Group) => outflows.filter((item) => outflowGroup(item) === group.group)
  const hiddenOptional = GROUPS.filter((group) => group.optional && itemsOf(group).length === 0)

  return (
    <section aria-label={text.title} className="month-screen">
      <div className="summary-card" role="group" aria-label={text.summary}>
        <SummaryValue label={text.planned} cents={total.plannedCents} />
        <SummaryValue label={text.paid} cents={total.paidCents} />
      </div>

      {error && !sheetOpen && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}

      {GROUPS.map((group) => {
        const groupItems = itemsOf(group)
        if (group.optional && groupItems.length === 0) return null
        const totals = outflowTotals(groupItems)
        return (
          <Card
            key={group.group}
            title={group.title}
            help={<InfoTip title={group.title} text={group.help} />}
            aside={<span className="num">{formatAmount(totals.plannedCents)}</span>}
          >
            {groupItems.length === 0 ? (
              <p className="card__empty">{text.empty}</p>
            ) : (
              <ul className="item-list">
                {groupItems.map((item) => (
                  <ItemRow
                    key={itemKey(item)}
                    name={item.name}
                    amount={item.amountCents}
                    status={item.status === 'done' ? 'paid' : 'pending'}
                    meta={itemCaption(item)}
                    badge={<Badge>{item.recurringItemId === null ? text.oneOff : text.recurring}</Badge>}
                    onToggle={() => void run(() => (item.status === 'done' ? markPending(item) : markDone(item)))}
                    onEditAmount={() => {
                      setError(null)
                      setEditing(item)
                    }}
                  />
                ))}
              </ul>
            )}
            {totals.plannedCents > 0 && (
              <p className={`card__note ${totals.toPayCents > 0 ? 'tone-estimated' : 'tone-neutral'}`}>
                {totals.toPayCents > 0
                  ? text.paidNote(formatAmount(totals.paidCents), formatAmount(totals.toPayCents))
                  : text.allPaid(formatAmount(totals.paidCents))}
              </p>
            )}
            <Button
              variant="ghost"
              aria-label={text.addIn(group.title)}
              disabled={busy}
              onClick={() => {
                setError(null)
                setAdding(group.group)
              }}
            >
              <PlusIcon size={20} />
              {text.add}
            </Button>
          </Card>
        )
      })}

      {hiddenOptional.map((group) => (
        <Button
          key={group.group}
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setError(null)
            setAdding(group.group)
          }}
        >
          <PlusIcon size={20} />
          {text.addContribution}
        </Button>
      ))}

      <EditAmountSheet
        item={editing && editableItem(editing)}
        onSave={(scope, value, name) => editing && void saveAmount(editing, scope, value, name)}
        onDelete={() => editing && void removeOneOff(editing)}
        deleteMessage={editing?.transactionId ? text.deletePaid : text.deletePending}
        busy={busy}
        onClose={() => setEditing(null)}
        error={editing ? error : null}
      />

      <ItemFormSheet
        open={addingGroup !== undefined}
        kind={addingGroup?.kind ?? 'fixed'}
        title={addingGroup?.newTitle ?? ''}
        month={month}
        busy={busy}
        error={adding ? error : null}
        onSave={(values) => addingGroup && void addItem(addingGroup, values)}
        onClose={() => setAdding(null)}
      />
    </section>
  )
}

function SummaryValue({ label, cents }: { label: string; cents: number }) {
  return (
    <div>
      <p className="summary-card__label">{label}</p>
      <p className="summary-card__amount" aria-label={`${label}: ${formatAmount(cents)}`}>
        {formatAmount(cents)}
      </p>
    </div>
  )
}

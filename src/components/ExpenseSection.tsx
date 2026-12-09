import { useRef, useState } from 'react'
import type { Month } from '../domain/month.ts'
import { isOutflow, outflowTotals, type OutflowKind } from '../domain/outflows.ts'
import type { MonthItem } from '../domain/recurrence.ts'
import { NoCheckingAccountError } from '../data/accounts.ts'
import {
  clearOverride,
  createOneOff,
  deleteOneOff,
  markDone,
  markPending,
  overrideAmount,
  renameItem,
  updateOneOffAmount,
} from '../data/monthEntries.ts'
import { changeAmountFrom, createRecurringItem, endRecurringItem } from '../data/recurring.ts'
import { Badge } from '../ui/Badge.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { EditAmountSheet, type EditScope } from '../ui/EditAmountSheet.tsx'
import { formatAmount } from '../ui/format.ts'
import { PlusIcon } from '../ui/icons.tsx'
import { InfoTip } from '../ui/InfoTip.tsx'
import { ItemFormSheet, type ItemFormValues } from '../ui/ItemFormSheet.tsx'
import { ItemRow } from '../ui/ItemRow.tsx'

type Group = { kind: OutflowKind; title: string; newTitle: string; help: string }

const GROUPS: Group[] = [
  {
    kind: 'fixed',
    title: 'Fixas',
    newTitle: 'Nova despesa fixa',
    help: 'Contas que se repetem todo mês (financiamento, escola, energia...).',
  },
  {
    kind: 'other_outflow',
    title: 'Outras saídas',
    newTitle: 'Nova saída',
    help: 'Pagamentos fora do dia a dia e dos cartões: dívidas, presentes, imprevistos.',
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
 * "Saídas" tab: Fixas and Outras saídas with planned and paid totals (SCREENS.md §2).
 * Marking an item paid takes it out of the checking account; undo puts it back (ADR-018).
 */
export default function ExpenseSection({ month, householdId, items, onChanged }: ExpenseSectionProps) {
  const [editing, setEditing] = useState<MonthItem | null>(null)
  const [adding, setAdding] = useState<OutflowKind | null>(null)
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

  async function saveAmount(item: MonthItem, scope: EditScope, cents: number, name: string) {
    const itemId = item.recurringItemId
    const amountChanged = cents !== item.amountCents
    const ok = await run(async () => {
      // Renaming touches the item (all months), never the amount history.
      if (scope !== 'end_from_month' && name !== item.name) await renameItem(item, name)
      if (itemId === null) {
        if (item.entryId === null) throw new Error('One-off without entry')
        if (amountChanged) await updateOneOffAmount(item.entryId, cents)
      } else if (scope === 'month') {
        // An unchanged amount must not pin this month with an override.
        if (amountChanged) await overrideAmount(itemId, item.month, cents)
      } else if (scope === 'from_month') {
        await changeAmountFrom(itemId, item.month, cents)
        // A single-month override would hide the new amount in this month.
        if (item.amountSource === 'entry') await clearOverride(itemId, item.month)
      } else {
        await endRecurringItem(itemId, item.month)
      }
    })
    if (ok) setEditing(null)
  }

  async function removeOneOff(item: MonthItem) {
    const entryId = item.entryId
    if (item.recurringItemId !== null || entryId === null) return
    const ok = await run(() => deleteOneOff(entryId))
    if (ok) setEditing(null)
  }

  async function addItem(kind: OutflowKind, values: ItemFormValues) {
    const ok = await run(() =>
      values.recurring
        ? createRecurringItem(householdId, {
            kind,
            name: values.name,
            defaultAmountCents: values.amount,
            startMonth: values.startMonth,
            endMonth: values.endMonth,
          })
        : createOneOff(householdId, { month: values.startMonth, kind, name: values.name, amountCents: values.amount }),
    )
    if (ok) setAdding(null)
  }

  const total = outflowTotals(outflows)
  const sheetOpen = editing !== null || adding !== null
  const addingGroup = GROUPS.find((group) => group.kind === adding)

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
        const groupItems = outflows.filter((item) => item.kind === group.kind)
        const totals = outflowTotals(groupItems, [group.kind])
        return (
          <Card
            key={group.kind}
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
                setAdding(group.kind)
              }}
            >
              <PlusIcon size={20} />
              {text.add}
            </Button>
          </Card>
        )
      })}

      <EditAmountSheet
        item={editing && { name: editing.name, amount: editing.amountCents, recurring: editing.recurringItemId !== null }}
        onSave={(scope, cents, name) => editing && void saveAmount(editing, scope, cents, name)}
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
        onSave={(values) => adding && void addItem(adding, values)}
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

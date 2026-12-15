import { useEffect, useRef, useState } from 'react'
import { defaultItemGroupId, itemGroupId, type BudgetGroup } from '../domain/budget.ts'
import type { Month } from '../domain/month.ts'
import { isOutflow, outflowTotals, type OutflowKind } from '../domain/outflows.ts'
import type { MonthItem } from '../domain/recurrence.ts'
import { NoCheckingAccountError } from '../data/accounts.ts'
import { listItemGroups } from '../data/budget.ts'
import { listDebts, type Debt } from '../data/debts.ts'
import { deleteOneOff, markDone, markPending } from '../data/monthEntries.ts'
import { useAuthorLabel } from './authors.ts'
import { itemContext, type PlanAccounts } from './moneyContext.ts'
import { createPlanItem, editableItem, itemCaption, saveItemEdit } from './planItemActions.ts'
import { Badge } from '../ui/Badge.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { EditAmountSheet, type EditScope } from '../ui/EditAmountSheet.tsx'
import { Money } from '../ui/Money.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { PlusIcon } from '../ui/icons.tsx'
import { InfoTip } from '../ui/InfoTip.tsx'
import { ItemFormSheet, type ItemFormValues } from '../ui/ItemFormSheet.tsx'
import { ItemRow } from '../ui/ItemRow.tsx'

/** A card of the tab: one outflow kind; each item also belongs to a budget group (ADR-030). */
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
  /** For the sheets' "where the money moves" (ADR-041). */
  accounts?: PlanAccounts
  /** Called after any change, so the month is loaded again. */
  onChanged: () => void
  /** Opens "Nova despesa fixa" (a hint or first step asked for it). */
  addFixed?: boolean
  onAddClosed?: () => void
}

/**
 * "Saídas" tab: Fixas and Outras saídas, with planned and paid totals (SCREENS.md §2). Each item
 * belongs to a budget group (ADR-030); one outside its card's default group says which. Marking an
 * item paid takes it out of the checking account; undo puts it back (ADR-018).
 */
export default function ExpenseSection({
  month,
  householdId,
  items,
  accounts = {},
  onChanged,
  addFixed = false,
  onAddClosed,
}: ExpenseSectionProps) {
  const money = useMoneyText()
  const authorLabel = useAuthorLabel()
  const [editing, setEditing] = useState<MonthItem | null>(null)
  const [picked, setAdding] = useState<OutflowKind | null>(null)
  const adding: OutflowKind | null = picked ?? (addFixed ? 'fixed' : null)
  const closeAdding = () => {
    setAdding(null)
    if (addFixed) onAddClosed?.()
  }
  // Budget groups for "Grupo do plano"; empty until loaded (or if loading fails: items then
  // take their kind's default group).
  const [groups, setGroups] = useState<BudgetGroup[]>([])
  // Open debts for "Dívida vinculada"; empty until loaded (or if loading fails: no select).
  const [debts, setDebts] = useState<Debt[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)

  useEffect(() => {
    let active = true
    listItemGroups().then(
      (value) => active && setGroups(value),
      () => undefined,
    )
    listDebts().then(
      (value) => active && setDebts(value),
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [])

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
    const ok = await run(() => createPlanItem(householdId, group.kind, values))
    if (ok) closeAdding()
  }

  const total = outflowTotals(outflows)
  const sheetOpen = editing !== null || adding !== null
  const addingGroup = GROUPS.find((group) => group.kind === adding)
  const itemsOf = (group: Group) => outflows.filter((item) => item.kind === group.kind)
  /** The percent caption; outside the kind's default group, the group's name; who entered it. */
  const meta = (item: MonthItem) => {
    const groupId = itemGroupId(item, groups)
    const groupName =
      groupId !== null && groupId !== defaultItemGroupId(item.kind, groups)
        ? groups.find((group) => group.id === groupId)?.name
        : undefined
    return [itemCaption(item), groupName, authorLabel(item.createdBy)].filter(Boolean).join(' · ') || undefined
  }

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
        const totals = outflowTotals(groupItems)
        return (
          <Card
            key={group.kind}
            title={group.title}
            help={<InfoTip title={group.title} text={group.help} />}
            aside={<Money cents={totals.plannedCents} />}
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
                    meta={meta(item)}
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
                  ? text.paidNote(money(totals.paidCents), money(totals.toPayCents))
                  : text.allPaid(money(totals.paidCents))}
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
        item={editing && editableItem(editing)}
        context={editing ? itemContext(editing.kind, accounts) : undefined}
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
        context={() => itemContext(addingGroup?.kind ?? 'fixed', accounts)}
        title={addingGroup?.newTitle ?? ''}
        month={month}
        busy={busy}
        error={adding ? error : null}
        onSave={(values) => addingGroup && void addItem(addingGroup, values)}
        onClose={closeAdding}
        groups={groups}
        debts={debts}
        defaultGroupId={addingGroup ? defaultItemGroupId(addingGroup.kind, groups) : null}
      />
    </section>
  )
}

function SummaryValue({ label, cents }: { label: string; cents: number }) {
  const money = useMoneyText()
  return (
    <div>
      <p className="summary-card__label">{label}</p>
      <p className="summary-card__amount" aria-label={`${label}: ${money(cents)}`}>
        <Money cents={cents} />
      </p>
    </div>
  )
}

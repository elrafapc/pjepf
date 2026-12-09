import { useRef, useState } from 'react'
import {
  businessCosts,
  businessRevenue,
  netProfit,
  otherIncome,
  ownerSalary,
  personalIncome,
  revenueToReceive,
} from '../domain/business.ts'
import type { Month } from '../domain/month.ts'
import type { ItemKind, MonthItem } from '../domain/recurrence.ts'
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
import { NoCheckingAccountError } from '../data/accounts.ts'
import { receiveProfit, undoProfit, type ProfitDistribution } from '../data/profitDistribution.ts'
import { changeAmountFrom, createRecurringItem, endRecurringItem } from '../data/recurring.ts'
import { Badge } from '../ui/Badge.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { EditAmountSheet, type EditScope } from '../ui/EditAmountSheet.tsx'
import { formatAmount } from '../ui/format.ts'
import { CheckIcon, PlusIcon } from '../ui/icons.tsx'
import { InfoTip } from '../ui/InfoTip.tsx'
import { ItemFormSheet, type ItemFormValues } from '../ui/ItemFormSheet.tsx'
import { ItemRow } from '../ui/ItemRow.tsx'

type IncomeKind = Extract<ItemKind, 'business_revenue' | 'business_cost' | 'personal_income'>

type Group = { kind: IncomeKind; title: string; newTitle: string; help: string; doneLabel: string }

const GROUPS: Record<IncomeKind, Group> = {
  business_revenue: {
    kind: 'business_revenue',
    title: 'Receitas do CNPJ',
    newTitle: 'Nova receita do CNPJ',
    help: 'O que a empresa fatura no mês.',
    doneLabel: 'Recebido',
  },
  business_cost: {
    kind: 'business_cost',
    title: 'Custos do CNPJ',
    newTitle: 'Novo custo do CNPJ',
    help: 'Tudo que a empresa paga, incluindo o pró-labore.',
    doneLabel: 'Pago',
  },
  personal_income: {
    kind: 'personal_income',
    title: 'Entradas pessoais',
    newTitle: 'Nova entrada pessoal',
    help: 'Dinheiro que cai direto na sua conta, fora da empresa (ex.: reembolsos). Não entra no dízimo nem no planejamento.',
    doneLabel: 'Recebido',
  },
}

const BLOCKS: { title: string; kinds: IncomeKind[] }[] = [
  { title: 'CNPJ', kinds: ['business_revenue', 'business_cost'] },
  { title: 'Pessoa física', kinds: ['personal_income'] },
]

const text = {
  title: 'Entradas',
  summary: 'Resumo do mês',
  netProfit: 'Saldo final',
  netProfitHelp: 'Receitas − custos do CNPJ. É o lucro que vai para a sua conta.',
  personalIncome: 'Renda pessoal',
  personalIncomeHelp: 'Pró-labore + saldo final. Base do dízimo e do planejamento.',
  empty: 'Nenhum item neste mês.',
  add: 'Adicionar',
  addIn: (title: string) => `Adicionar em ${title}`,
  recurring: 'Recorrente',
  oneOff: 'Avulso',
  ownerSalary: 'Pró-labore',
  toReceive: 'A receber',
  toReceiveNote: (amount: string) => `${amount} a receber`,
  ownerSalaryNote: (amount: string) => `Pró-labore ${amount} incluso nos custos`,
  saveError: 'Não foi possível salvar. Tente novamente.',
  deletePending: 'O item avulso sai deste mês.',
  deletePaid: 'O item avulso sai deste mês. O recebimento também sai da conta corrente.',
  noChecking: 'Cadastre a conta corrente em Contas para registrar o recebimento.',
  received: 'Recebido',
  profit: 'Distribuição de lucro',
  profitHelp: 'O saldo final que sai do CNPJ para a conta corrente. Ao marcar como recebido, entra na conta corrente.',
  profitRow: 'Saldo final para a conta corrente',
  profitToggle: 'Recebido: Distribuição de lucro',
  profitReceivedNote: (received: string, current: string) => `Recebido ${received}; saldo final atual ${current}`,
  pending: 'Pendente',
}

const INCOME_KINDS = new Set<ItemKind>(Object.keys(GROUPS) as IncomeKind[])

function itemKey(item: MonthItem): string {
  return item.entryId ?? item.recurringItemId ?? item.name
}

export type IncomeSectionProps = {
  month: Month
  householdId: string
  items: readonly MonthItem[]
  /** The month's received profit distribution; null or omitted = not received. */
  profit?: ProfitDistribution | null
  /** Called after any change, so the month is loaded again. */
  onChanged: () => void
}

/** "Entradas" tab: summary, then the CNPJ and Pessoa física blocks (SCREENS.md §2). */
export default function IncomeSection({ month, householdId, items, profit = null, onChanged }: IncomeSectionProps) {
  const [editing, setEditing] = useState<MonthItem | null>(null)
  const [adding, setAdding] = useState<IncomeKind | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)

  const income = items.filter((item) => INCOME_KINDS.has(item.kind))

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

  async function addItem(kind: IncomeKind, values: ItemFormValues) {
    const ok = await run(() =>
      values.recurring
        ? createRecurringItem(householdId, {
            kind,
            name: values.name,
            defaultAmountCents: values.amount,
            startMonth: values.startMonth,
            endMonth: values.endMonth,
            isOwnerSalary: kind === 'business_cost' && values.isOwnerSalary,
          })
        : createOneOff(householdId, { month: values.startMonth, kind, name: values.name, amountCents: values.amount }),
    )
    if (ok) setAdding(null)
  }

  const toReceive = revenueToReceive(income)
  const salary = ownerSalary(income)
  const totals: Record<IncomeKind, number> = {
    business_revenue: businessRevenue(income),
    business_cost: businessCosts(income),
    personal_income: otherIncome(income),
  }
  const notes: Partial<Record<IncomeKind, { text: string; tone: string }>> = {
    ...(toReceive > 0 && {
      business_revenue: { text: text.toReceiveNote(formatAmount(toReceive)), tone: 'tone-estimated' },
    }),
    ...(salary > 0 && {
      business_cost: { text: text.ownerSalaryNote(formatAmount(salary)), tone: 'tone-neutral' },
    }),
  }
  const sheetOpen = editing !== null || adding !== null
  const profitCents = netProfit(income)

  return (
    <section aria-label={text.title} className="month-screen">
      <div className="summary-card" role="group" aria-label={text.summary}>
        <SummaryValue label={text.netProfit} help={text.netProfitHelp} cents={profitCents} />
        <SummaryValue label={text.personalIncome} help={text.personalIncomeHelp} cents={personalIncome(income)} />
      </div>

      {error && !sheetOpen && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}

      {BLOCKS.map((block) => (
        <section key={block.title} className="block" aria-label={block.title}>
          <h2 className="block__title">{block.title}</h2>
          {block.kinds.map((kind) => {
            const group = GROUPS[kind]
            const groupItems = income.filter((item) => item.kind === kind)
            const note = notes[kind]
            return (
              <Card
                key={kind}
                title={group.title}
                help={<InfoTip title={group.title} text={group.help} />}
                aside={<span className="num">{formatAmount(totals[kind])}</span>}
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
                        toggleLabel={`${item.isOwnerSalary ? text.received : group.doneLabel}: ${item.name}`}
                        meta={metaFor(item)}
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
                {note && <p className={`card__note ${note.tone}`}>{note.text}</p>}
                <Button
                  variant="ghost"
                  aria-label={text.addIn(group.title)}
                  disabled={busy}
                  onClick={() => {
                    setError(null)
                    setAdding(kind)
                  }}
                >
                  <PlusIcon size={20} />
                  {text.add}
                </Button>
              </Card>
            )
          })}
          {block.kinds.includes('business_revenue') && (profit || profitCents > 0) && (
            <ProfitCard
              current={profitCents}
              profit={profit}
              busy={busy}
              onToggle={() =>
                void run(() => (profit ? undoProfit(month) : receiveProfit(householdId, month, profitCents)))
              }
            />
          )}
        </section>
      ))}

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
        open={adding !== null}
        kind={adding ?? 'business_revenue'}
        title={adding ? GROUPS[adding].newTitle : ''}
        month={month}
        busy={busy}
        error={adding ? error : null}
        onSave={(values) => adding && void addItem(adding, values)}
        onClose={() => setAdding(null)}
      />
    </section>
  )
}

function metaFor(item: MonthItem) {
  if (item.isOwnerSalary) return text.ownerSalary
  if (item.kind === 'business_revenue' && item.status !== 'done') return text.toReceive
  return undefined
}

function SummaryValue({ label, help, cents }: { label: string; help: string; cents: number }) {
  return (
    <div>
      <p className="summary-card__label">
        {label}
        <InfoTip title={label} text={help} />
      </p>
      <p className="summary-card__amount" aria-label={`${label}: ${formatAmount(cents)}`}>
        {formatAmount(cents)}
      </p>
    </div>
  )
}

type ProfitCardProps = { current: number; profit: ProfitDistribution | null; busy: boolean; onToggle: () => void }

/** Profit distribution received into checking (ADR-017). Its amount is the net profit, so it is not editable. */
function ProfitCard({ current, profit, busy, onToggle }: ProfitCardProps) {
  const received = profit !== null
  const amount = profit?.amountCents ?? current
  return (
    <Card title={text.profit} help={<InfoTip title={text.profit} text={text.profitHelp} />}>
      <ul className="item-list">
        <li className={received ? 'item-row item-row--paid' : 'item-row'}>
          <button
            type="button"
            role="checkbox"
            aria-checked={received}
            aria-label={text.profitToggle}
            className="item-row__toggle"
            disabled={busy}
            onClick={onToggle}
          >
            <span className="item-row__check">{received && <CheckIcon size={16} />}</span>
          </button>
          <div className="item-row__body">
            <span className="item-row__name">{text.profitRow}</span>
            {!received && (
              <span className="item-row__meta">
                <span className="item-row__dot" aria-hidden="true" />
                <span className="visually-hidden">{text.pending}</span>
              </span>
            )}
          </div>
          <span className="item-row__amount item-row__amount--static num">{formatAmount(amount)}</span>
        </li>
      </ul>
      {received && amount !== current && (
        <p className="card__note tone-estimated">{text.profitReceivedNote(formatAmount(amount), formatAmount(current))}</p>
      )}
    </Card>
  )
}

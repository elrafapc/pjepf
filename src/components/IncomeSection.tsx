import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  businessCosts,
  businessRevenue,
  netProfit,
  otherIncome,
  ownerSalary,
  personalIncome,
  revenueToReceive,
  suggestedDistribution,
} from '../domain/business.ts'
import type { Month } from '../domain/month.ts'
import type { ItemKind, MonthItem } from '../domain/recurrence.ts'
import { deleteOneOff, markDone, markPending } from '../data/monthEntries.ts'
import { NoBusinessAccountError, NoCheckingAccountError } from '../data/accounts.ts'
import {
  createDistribution,
  deleteDistribution,
  DistributionTooLargeError,
  updateDistribution,
  type BusinessMonth,
  type Distribution,
  type DistributionInput,
} from '../data/profitDistribution.ts'
import { localDate } from '../data/transactions.ts'
import { AuthorNote } from './AuthorNote.tsx'
import { useAuthorLabel } from './authors.ts'
import { itemContext, type PlanAccounts } from './moneyContext.ts'
import { createPlanItem, editableItem, itemCaption, saveItemEdit } from './planItemActions.ts'
import { AmountInput } from '../ui/AmountInput.tsx'
import { Badge } from '../ui/Badge.tsx'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { ConfirmDelete } from '../ui/ConfirmDelete.tsx'
import { EditAmountSheet, type EditScope } from '../ui/EditAmountSheet.tsx'
import { Field } from '../ui/Field.tsx'
import { shortDate } from '../ui/format.ts'
import { Money } from '../ui/Money.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { PlusIcon } from '../ui/icons.tsx'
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
    help: 'Dinheiro que cai direto na sua conta, fora da empresa: salário, reembolsos. Só o salário entra no planejamento e nos itens em % da renda.',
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
  netProfit: 'Saldo final previsto',
  netProfitHelp: 'Receitas − custos do mês.',
  distributed: 'Já distribuído no mês',
  distributedHelp: 'Tudo o que saiu da Conta PJ para a conta corrente neste mês: pró-labore pago e distribuições de lucro.',
  businessBalance: 'Conta PJ',
  businessBalanceHelp: 'Dinheiro que está na empresa agora. É o máximo que dá para distribuir.',
  noBusinessBalance: 'Sem Conta PJ',
  checkingBalance: 'Conta corrente',
  checkingBalanceHelp: 'Saldo atual da sua conta corrente.',
  noCheckingBalance: 'Sem conta corrente',
  personalIncome: 'Renda pessoal',
  personalIncomeHelp: 'Salário + pró-labore + saldo final. Base do planejamento e dos itens em % da renda.',
  salaryIncomeHelp: 'A soma dos seus salários. Base do planejamento e dos itens em % da renda.',
  empty: 'Nenhum item neste mês.',
  add: 'Adicionar',
  addIn: (title: string) => `Adicionar em ${title}`,
  recurring: 'Recorrente',
  oneOff: 'Avulso',
  ownerSalary: 'Pró-labore',
  salary: 'Salário',
  toReceive: 'A receber',
  toReceiveNote: (amount: string) => `${amount} a receber`,
  ownerSalaryNote: (amount: string) => `Pró-labore ${amount} incluso nos custos`,
  saveError: 'Não foi possível salvar. Tente novamente.',
  deletePending: 'O item avulso sai deste mês.',
  deletePaid: 'O item avulso sai deste mês. O recebimento também sai da conta corrente.',
  deletePaidBusiness: 'O item avulso sai deste mês. O lançamento na Conta PJ também é desfeito.',
  noChecking: 'Cadastre a conta corrente em Contas para registrar o recebimento.',
  noBusiness: 'Cadastre a Conta PJ em Contas para registrar receitas, custos e distribuições.',
  tooLarge: (amount: string) => `A distribuição não pode passar do saldo da Conta PJ (${amount}).`,
  goToAccounts: 'Ir para Contas',
  received: 'Recebido',
  distributions: 'Distribuições de lucro',
  distributionsHelp: 'Dinheiro que sai da Conta PJ para a conta corrente. Pode ser em várias vezes, de qualquer valor, até o saldo da Conta PJ.',
  noDistributions: 'Nenhuma distribuição neste mês.',
  distribute: 'Registrar distribuição',
  distribution: 'Distribuição de lucro',
  editDistribution: 'Editar distribuição',
  openDistribution: (date: string, amount: string) => `Editar distribuição de ${date}, ${amount}`,
  left: (amount: string) => `Falta distribuir ${amount} do saldo final previsto`,
  amount: 'Valor',
  amountHelp: (amount: string) => `Sugestão: ${amount} (o que falta distribuir, até o saldo da Conta PJ).`,
  date: 'Data',
  cancel: 'Cancelar',
  save: 'Salvar',
  deleteDistribution: 'A distribuição sai da Conta PJ e da conta corrente.',
  errors: { amount: 'Informe o valor.', date: 'Informe a data.' },
}

const INCOME_KINDS = new Set<ItemKind>(Object.keys(GROUPS) as IncomeKind[])

function itemKey(item: MonthItem): string {
  return item.entryId ?? item.recurringItemId ?? item.name
}

export type IncomeSectionProps = {
  month: Month
  householdId: string
  items: readonly MonthItem[]
  /** The Conta PJ's balance and the month's distributions (ADR-031); omitted = no business account. */
  business?: BusinessMonth
  /** For the sheets' "where the money moves" (ADR-041). */
  accounts?: PlanAccounts
  /** Called after any change, so the month is loaded again. */
  onChanged: () => void
}

/** "Entradas" tab: summary, then the CNPJ and Pessoa física blocks (SCREENS.md §2). */
const NO_BUSINESS: BusinessMonth = {
  account: null,
  balanceCents: null,
  distributions: [],
  distributedCents: 0,
  toOwnerCents: 0,
  checkingBalanceCents: null,
}

function errorMessage(failure: unknown, money: (cents: number) => string): string {
  if (failure instanceof NoBusinessAccountError) return text.noBusiness
  if (failure instanceof NoCheckingAccountError) return text.noChecking
  if (failure instanceof DistributionTooLargeError) return text.tooLarge(money(Math.max(failure.availableCents, 0)))
  return text.saveError
}

type DistributionSheetState = { distribution: Distribution | null }

export default function IncomeSection({ month, householdId, items, business = NO_BUSINESS, accounts = {}, onChanged }: IncomeSectionProps) {
  const money = useMoneyText()
  const authorLabel = useAuthorLabel()
  const [editing, setEditing] = useState<MonthItem | null>(null)
  const [adding, setAdding] = useState<IncomeKind | null>(null)
  const [distributing, setDistributing] = useState<DistributionSheetState | null>(null)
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
      setError(errorMessage(failure, money))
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

  async function saveDistribution(values: Required<DistributionInput>) {
    const current = distributing?.distribution
    const ok = await run(() =>
      current ? updateDistribution(current.transferGroup, values) : createDistribution(month, values),
    )
    if (ok) setDistributing(null)
  }

  async function removeDistribution() {
    const current = distributing?.distribution
    if (!current) return
    const ok = await run(() => deleteDistribution(current.transferGroup))
    if (ok) setDistributing(null)
  }

  async function addItem(kind: IncomeKind, values: ItemFormValues) {
    const ok = await run(() => createPlanItem(householdId, kind, values))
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
      business_revenue: { text: text.toReceiveNote(money(toReceive)), tone: 'tone-estimated' },
    }),
    ...(salary > 0 && {
      business_cost: { text: text.ownerSalaryNote(money(salary)), tone: 'tone-neutral' },
    }),
  }
  const sheetOpen = editing !== null || adding !== null || distributing !== null
  const profitCents = netProfit(income)
  const suggestion = suggestedDistribution(business.balanceCents ?? 0, profitCents, business.distributedCents)

  return (
    <section aria-label={text.title} className="month-screen">
      <div className="income-summary" role="group" aria-label={text.summary}>
        <div className="income-summary__balances">
          {!business.hidden && (
            <SummaryValue
              label={text.businessBalance}
              help={text.businessBalanceHelp}
              cents={business.balanceCents}
              empty={text.noBusinessBalance}
            />
          )}
          <SummaryValue
            label={text.checkingBalance}
            help={text.checkingBalanceHelp}
            cents={business.checkingBalanceCents}
            empty={text.noCheckingBalance}
          />
        </div>
        <div className="income-summary__month">
          {!business.hidden && <SummaryValue label={text.netProfit} help={text.netProfitHelp} cents={profitCents} />}
          <SummaryValue
            label={text.personalIncome}
            help={business.hidden ? text.salaryIncomeHelp : text.personalIncomeHelp}
            cents={personalIncome(income)}
          />
          {!business.hidden && <SummaryValue label={text.distributed} help={text.distributedHelp} cents={business.toOwnerCents} />}
        </div>
      </div>

      {error && !sheetOpen && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}

      {BLOCKS.filter((block) => !(business.hidden && block.kinds.includes('business_revenue'))).map((block) => (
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
                aside={<Money cents={totals[kind]} />}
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
                        meta={[metaFor(item), authorLabel(item.createdBy)].filter(Boolean).join(' · ') || undefined}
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
          {block.kinds.includes('business_revenue') && (
            <DistributionsCard
              business={business}
              leftCents={Math.max(profitCents - business.distributedCents, 0)}
              busy={busy}
              onOpen={(distribution) => {
                setError(null)
                setDistributing({ distribution })
              }}
            />
          )}
        </section>
      ))}

      <EditAmountSheet
        item={editing && editableItem(editing)}
        context={editing ? itemContext(editing.kind, accounts, editing.isOwnerSalary) : undefined}
        onSave={(scope, value, name) => editing && void saveAmount(editing, scope, value, name)}
        onDelete={() => editing && void removeOneOff(editing)}
        deleteMessage={
          !editing?.transactionId
            ? text.deletePending
            : editing.kind === 'personal_income'
              ? text.deletePaid
              : text.deletePaidBusiness
        }
        busy={busy}
        onClose={() => setEditing(null)}
        error={editing ? error : null}
      />

      {distributing && (
        <DistributionSheet
          distribution={distributing.distribution}
          suggestedCents={suggestion}
          busy={busy}
          error={error}
          onSave={(values) => void saveDistribution(values)}
          onDelete={() => void removeDistribution()}
          onClose={() => setDistributing(null)}
        />
      )}

      <ItemFormSheet
        open={adding !== null}
        kind={adding ?? 'business_revenue'}
        context={(isOwnerSalary) => itemContext(adding ?? 'business_revenue', accounts, isOwnerSalary)}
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
  const caption = itemCaption(item)
  if (item.isOwnerSalary) return caption ? `${text.ownerSalary} · ${caption}` : text.ownerSalary
  if (item.isSalary) return caption ? `${text.salary} · ${caption}` : text.salary
  if (caption) return caption
  if (item.kind === 'business_revenue' && item.status !== 'done') return text.toReceive
  return undefined
}

function SummaryValue({ label, help, cents, empty }: { label: string; help: string; cents: number | null; empty?: string }) {
  const money = useMoneyText()
  const value = cents === null ? (empty ?? '') : money(cents)
  return (
    <div className="income-summary__item">
      <p className="income-summary__label">{label}</p>
      <InfoTip title={label} text={help} />
      <p
        className={cents !== null && cents < 0 ? 'income-summary__amount tone-alert' : 'income-summary__amount'}
        aria-label={`${label}: ${value}`}
      >
        {value}
      </p>
    </div>
  )
}

type DistributionsCardProps = {
  business: BusinessMonth
  /** Saldo final previsto − já distribuído, never below 0. */
  leftCents: number
  busy: boolean
  /** null = a new distribution. */
  onOpen: (distribution: Distribution | null) => void
}

/** The month's profit distributions, Conta PJ → conta corrente (ADR-031). */
function DistributionsCard({ business, leftCents, busy, onOpen }: DistributionsCardProps) {
  const money = useMoneyText()
  return (
    <Card
      title={text.distributions}
      help={<InfoTip title={text.distributions} text={text.distributionsHelp} />}
      aside={<Money cents={business.distributedCents} />}
    >
      {business.account === null ? (
        <>
          <p className="card__empty">{text.noBusiness}</p>
          <Link to="/contas" className="btn btn--ghost">
            {text.goToAccounts}
          </Link>
        </>
      ) : (
        <>
          {business.distributions.length === 0 ? (
            <p className="card__empty">{text.noDistributions}</p>
          ) : (
            <ul className="tx-list" aria-label={text.distributions}>
              {business.distributions.map((distribution) => (
                <li key={distribution.transferGroup} className="tx-row tx-row--action">
                  <button
                    type="button"
                    className="tx-row__open"
                    aria-label={text.openDistribution(shortDate(distribution.date), money(distribution.amountCents))}
                    onClick={() => onOpen(distribution)}
                  >
                    <div className="tx-row__body">
                      <span className="tx-row__name">{text.distribution}</span>
                      <span className="tx-row__meta">
                        {shortDate(distribution.date)}
                        <AuthorNote createdBy={distribution.createdBy} />
                      </span>
                    </div>
                    <span className="tx-row__amount num"><Money cents={distribution.amountCents} /></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {leftCents > 0 && <p className="card__note tone-estimated">{text.left(money(leftCents))}</p>}
          <Button variant="secondary" disabled={busy} onClick={() => onOpen(null)}>
            <PlusIcon size={20} />
            {text.distribute}
          </Button>
        </>
      )}
    </Card>
  )
}

type DistributionSheetProps = {
  /** null = a new distribution. */
  distribution: Distribution | null
  /** Prefill of a new distribution: min(Saldo da Conta PJ, saldo final previsto − já distribuído). */
  suggestedCents: number
  busy: boolean
  error: string | null
  onSave: (values: Required<DistributionInput>) => void
  onDelete: () => void
  onClose: () => void
}

/** "Registrar distribuição" / "Editar distribuição": amount and date; several per month allowed. */
export function DistributionSheet({ distribution, suggestedCents, busy, error, onSave, onDelete, onClose }: DistributionSheetProps) {
  const money = useMoneyText()
  const title = distribution ? text.editDistribution : text.distribute
  const [amount, setAmount] = useState(distribution?.amountCents ?? suggestedCents)
  const [date, setDate] = useState(distribution?.date ?? localDate())
  const [errors, setErrors] = useState<{ amount?: string; date?: string }>({})

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const found = {
      amount: amount <= 0 ? text.errors.amount : undefined,
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? undefined : text.errors.date,
    }
    setErrors(found)
    if (found.amount || found.date) return
    onSave({ amountCents: amount, date })
  }

  return (
    <BottomSheet
      open
      title={title}
      onClose={onClose}
      action={
        <Button variant="ghost" onClick={onClose}>
          {text.cancel}
        </Button>
      }
    >
      <form className="item-form" aria-label={title} noValidate onSubmit={handleSubmit}>
        <div>
          <AmountInput label={text.amount} value={amount} onChange={setAmount} autoFocus />
          {errors.amount && (
            <p className="field__error" role="alert">
              {errors.amount}
            </p>
          )}
          {!distribution && <p className="field__help">{text.amountHelp(money(suggestedCents))}</p>}
        </div>
        <Field label={text.date} error={errors.date}>
          {(control) => (
            <input {...control} className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          )}
        </Field>
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
        {distribution && <ConfirmDelete message={text.deleteDistribution} busy={busy} onConfirm={onDelete} />}
      </form>
    </BottomSheet>
  )
}

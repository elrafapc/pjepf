import { useState, type CSSProperties, type FormEvent } from 'react'
import {
  businessCosts,
  businessRevenue,
  netProfit,
  otherIncome,
  ownerSalary,
  personalIncome,
  revenueToReceive,
} from '../domain/business.ts'
import { formatBRL, parseBRL } from '../domain/money.ts'
import { compareMonths, isMonth, type Month } from '../domain/month.ts'
import type { ItemKind, MonthItem } from '../domain/recurrence.ts'
import {
  clearOverride,
  createOneOff,
  markDone,
  markPending,
  overrideAmount,
  updateOneOffAmount,
} from '../data/monthEntries.ts'
import { changeAmountFrom, createRecurringItem } from '../data/recurring.ts'

type IncomeKind = Extract<ItemKind, 'business_revenue' | 'business_cost' | 'personal_income'>

const GROUPS: { kind: IncomeKind; title: string; doneLabel: string }[] = [
  { kind: 'business_revenue', title: 'Receitas do CNPJ', doneLabel: 'Recebido' },
  { kind: 'business_cost', title: 'Custos do CNPJ', doneLabel: 'Pago' },
  { kind: 'personal_income', title: 'Outras entradas', doneLabel: 'Recebido' },
]

const text = {
  title: 'Entradas',
  empty: 'Nenhum item neste mês.',
  add: 'Adicionar',
  name: 'Nome',
  amount: 'Valor (R$)',
  recurring: 'Todo mês',
  oneOff: 'Só uma vez',
  frequency: 'Frequência',
  startMonth: 'Mês inicial',
  oneOffMonth: 'Mês',
  endMonth: 'Mês final (opcional)',
  ownerSalary: 'É o pró-labore',
  ownerSalaryTag: 'pró-labore',
  toReceive: 'a receber',
  save: 'Salvar',
  cancel: 'Cancelar',
  newAmount: 'Novo valor (R$)',
  thisMonthOnly: 'Só este mês',
  fromThisMonth: 'A partir deste mês',
  editAmount: (name: string) => `Editar valor de ${name}`,
  totals: {
    revenue: 'Receitas do CNPJ',
    toReceive: 'A receber',
    costs: 'Custos do CNPJ',
    ownerSalary: 'Pró-labore (incluso nos custos)',
    netProfit: 'Saldo final',
    otherIncome: 'Outras entradas',
    personalIncome: 'Renda pessoal',
  },
  errors: {
    amount: 'Valor inválido. Use o formato 1.234,56.',
    name: 'Informe o nome.',
    month: 'Informe o mês.',
    endBeforeStart: 'O mês final não pode ser antes do mês inicial.',
    save: 'Não foi possível salvar. Tente novamente.',
  },
}

const touch: CSSProperties = { minHeight: 44, minWidth: 44, fontSize: 16 }
const field: CSSProperties = { ...touch, display: 'block', width: '100%', boxSizing: 'border-box' }
const row: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }

/** Parses a non-negative BRL amount; null when invalid. */
function parseAmount(input: string): number | null {
  try {
    const cents = parseBRL(input)
    return cents >= 0 ? cents : null
  } catch {
    return null
  }
}

/** "2026-12" (input type=month) → "2026-12-01"; null when empty or invalid. */
function fromMonthInput(value: string): Month | null {
  const month = `${value}-01`
  return isMonth(month) ? month : null
}

function plainAmount(cents: number): string {
  return formatBRL(cents).replace(/^R\$\s*/, '')
}

function itemKey(item: MonthItem): string {
  return item.entryId ?? item.recurringItemId ?? ''
}

type Run = (action: () => Promise<unknown>) => Promise<boolean>

export type IncomeSectionProps = {
  month: Month
  householdId: string
  items: readonly MonthItem[]
  /** Called after any change, so the month is loaded again. */
  onChanged: () => void
}

export default function IncomeSection({ month, householdId, items, onChanged }: IncomeSectionProps) {
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState<IncomeKind | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const income = items.filter((item) => GROUPS.some((group) => group.kind === item.kind))

  const run: Run = async (action) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      onChanged()
      return true
    } catch {
      setError(text.errors.save)
      return false
    } finally {
      setBusy(false)
    }
  }

  const toReceive = revenueToReceive(income)
  const totals: [string, number][] = [
    [text.totals.revenue, businessRevenue(income)],
    ...(toReceive > 0 ? [[text.totals.toReceive, toReceive] as [string, number]] : []),
    [text.totals.costs, businessCosts(income)],
    [text.totals.ownerSalary, ownerSalary(income)],
    [text.totals.netProfit, netProfit(income)],
    [text.totals.otherIncome, otherIncome(income)],
    [text.totals.personalIncome, personalIncome(income)],
  ]

  return (
    <section aria-labelledby="income-title">
      <h2 id="income-title">{text.title}</h2>
      {error && <p role="alert">{error}</p>}

      {GROUPS.map((group) => {
        const groupItems = income.filter((item) => item.kind === group.kind)
        return (
          <section key={group.kind} aria-label={group.title} style={{ marginBottom: 24 }}>
            <h3>{group.title}</h3>
            {groupItems.length === 0 && <p>{text.empty}</p>}
            <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {groupItems.map((item) => (
                <IncomeRow
                  key={itemKey(item)}
                  item={item}
                  doneLabel={group.doneLabel}
                  editing={editing === itemKey(item)}
                  busy={busy}
                  onEdit={() => setEditing(itemKey(item))}
                  onCloseEditor={() => setEditing(null)}
                  run={run}
                />
              ))}
            </ul>
            {adding === group.kind ? (
              <AddItemForm
                kind={group.kind}
                title={group.title}
                month={month}
                householdId={householdId}
                busy={busy}
                run={run}
                onClose={() => setAdding(null)}
              />
            ) : (
              <button
                type="button"
                style={touch}
                aria-label={`${text.add} em ${group.title}`}
                onClick={() => setAdding(group.kind)}
              >
                {text.add}
              </button>
            )}
          </section>
        )
      })}

      <dl aria-label="Totais" style={{ margin: 0 }}>
        {totals.map(([label, cents]) => (
          <div key={label} style={{ ...row, justifyContent: 'space-between', padding: '4px 0' }}>
            <dt style={{ fontWeight: label === text.totals.personalIncome ? 'bold' : undefined }}>{label}</dt>
            <dd style={{ margin: 0, fontWeight: label === text.totals.personalIncome ? 'bold' : undefined }}>
              {formatBRL(cents)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

type IncomeRowProps = {
  item: MonthItem
  doneLabel: string
  editing: boolean
  busy: boolean
  onEdit: () => void
  onCloseEditor: () => void
  run: Run
}

function IncomeRow({ item, doneLabel, editing, busy, onEdit, onCloseEditor, run }: IncomeRowProps) {
  const done = item.status === 'done'
  return (
    <li style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
      <div style={row}>
        <span style={{ flex: '1 1 8rem', overflowWrap: 'anywhere' }}>
          {item.name}
          {item.isOwnerSalary && <small> · {text.ownerSalaryTag}</small>}
          {item.kind === 'business_revenue' && !done && <small> · {text.toReceive}</small>}
        </span>
        <button type="button" style={touch} aria-label={text.editAmount(item.name)} disabled={busy} onClick={onEdit}>
          {formatBRL(item.amountCents)}
        </button>
        <label style={{ ...row, ...touch, gap: 4 }}>
          <input
            type="checkbox"
            checked={done}
            disabled={busy}
            aria-label={`${doneLabel}: ${item.name}`}
            style={{ width: 24, height: 24 }}
            onChange={() => void run(() => (done ? markPending(item) : markDone(item)))}
          />
          {doneLabel}
        </label>
      </div>
      {editing && <AmountEditor item={item} busy={busy} run={run} onClose={onCloseEditor} />}
    </li>
  )
}

type AmountEditorProps = { item: MonthItem; busy: boolean; run: Run; onClose: () => void }

function AmountEditor({ item, busy, run, onClose }: AmountEditorProps) {
  const [value, setValue] = useState(plainAmount(item.amountCents))
  const [invalid, setInvalid] = useState(false)
  const recurringItemId = item.recurringItemId

  async function save(scope: 'month' | 'from') {
    const cents = parseAmount(value)
    if (cents === null) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    const ok = await run(async () => {
      if (recurringItemId === null) {
        if (item.entryId === null) throw new Error('One-off without entry')
        await updateOneOffAmount(item.entryId, cents)
      } else if (scope === 'month') {
        await overrideAmount(recurringItemId, item.month, cents)
      } else {
        await changeAmountFrom(recurringItemId, item.month, cents)
        // A single-month override would hide the new amount in this month.
        if (item.amountSource === 'entry') await clearOverride(recurringItemId, item.month)
      }
    })
    if (ok) onClose()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // Enter / the first button: this month only (or the one-off itself).
    void save('month')
  }

  return (
    <form onSubmit={handleSubmit} style={{ marginTop: 8 }}>
      <label>
        {text.newAmount}
        <input
          inputMode="decimal"
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          aria-invalid={invalid}
          style={field}
        />
      </label>
      {invalid && <p role="alert">{text.errors.amount}</p>}
      <div style={{ ...row, marginTop: 8 }}>
        {recurringItemId === null ? (
          <button type="submit" style={touch} disabled={busy}>
            {text.save}
          </button>
        ) : (
          <>
            <button type="submit" style={touch} disabled={busy}>
              {text.thisMonthOnly}
            </button>
            <button type="button" style={touch} disabled={busy} onClick={() => void save('from')}>
              {text.fromThisMonth}
            </button>
          </>
        )}
        <button type="button" style={touch} onClick={onClose}>
          {text.cancel}
        </button>
      </div>
    </form>
  )
}

type AddItemFormProps = {
  kind: IncomeKind
  title: string
  month: Month
  householdId: string
  busy: boolean
  run: Run
  onClose: () => void
}

function AddItemForm({ kind, title, month, householdId, busy, run, onClose }: AddItemFormProps) {
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [recurring, setRecurring] = useState(true)
  const [start, setStart] = useState(month.slice(0, 7))
  const [end, setEnd] = useState('')
  const [isOwnerSalary, setIsOwnerSalary] = useState(false)
  const [invalid, setInvalid] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cents = parseAmount(amount)
    const startMonth = fromMonthInput(start)
    const endMonth = recurring && end ? fromMonthInput(end) : null
    let problem: string | null = null
    if (!name.trim()) problem = text.errors.name
    else if (cents === null) problem = text.errors.amount
    else if (startMonth === null || (recurring && end && endMonth === null)) problem = text.errors.month
    else if (endMonth !== null && compareMonths(endMonth, startMonth) < 0) problem = text.errors.endBeforeStart
    setInvalid(problem)
    if (problem || cents === null || startMonth === null) return

    const ok = await run(() =>
      recurring
        ? createRecurringItem(householdId, {
            kind,
            name,
            defaultAmountCents: cents,
            startMonth,
            endMonth,
            isOwnerSalary: kind === 'business_cost' && isOwnerSalary,
          })
        : createOneOff(householdId, { month: startMonth, kind, name, amountCents: cents }),
    )
    if (ok) onClose()
  }

  return (
    <form onSubmit={handleSubmit} aria-label={`${text.add} em ${title}`} style={{ display: 'grid', gap: 12, marginTop: 8 }}>
      <label>
        {text.name}
        <input value={name} onChange={(event) => setName(event.target.value)} style={field} />
      </label>
      <label>
        {text.amount}
        <input
          inputMode="decimal"
          placeholder="0,00"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          style={field}
        />
      </label>
      <fieldset style={{ ...row, border: 0, padding: 0, margin: 0 }}>
        <legend>{text.frequency}</legend>
        <label style={{ ...row, ...touch, gap: 4 }}>
          <input type="radio" name={`frequency-${kind}`} checked={recurring} onChange={() => setRecurring(true)} />
          {text.recurring}
        </label>
        <label style={{ ...row, ...touch, gap: 4 }}>
          <input type="radio" name={`frequency-${kind}`} checked={!recurring} onChange={() => setRecurring(false)} />
          {text.oneOff}
        </label>
      </fieldset>
      <label>
        {recurring ? text.startMonth : text.oneOffMonth}
        <input type="month" value={start} onChange={(event) => setStart(event.target.value)} style={field} />
      </label>
      {recurring && (
        <label>
          {text.endMonth}
          <input type="month" value={end} onChange={(event) => setEnd(event.target.value)} style={field} />
        </label>
      )}
      {recurring && kind === 'business_cost' && (
        <label style={{ ...row, ...touch, gap: 4 }}>
          <input type="checkbox" checked={isOwnerSalary} onChange={(event) => setIsOwnerSalary(event.target.checked)} />
          {text.ownerSalary}
        </label>
      )}
      {invalid && <p role="alert">{invalid}</p>}
      <div style={row}>
        <button type="submit" style={touch} disabled={busy}>
          {text.save}
        </button>
        <button type="button" style={touch} onClick={onClose}>
          {text.cancel}
        </button>
      </div>
    </form>
  )
}

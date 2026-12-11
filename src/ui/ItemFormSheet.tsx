import { useId, useState, type FormEvent } from 'react'
import { addMonths, compareMonths, monthLabel, type Month } from '../domain/month.ts'
import { allowedBases, parsePercent, type AmountType, type PercentBase } from '../domain/percent.ts'
import type { ItemKind } from '../domain/recurrence.ts'
import { AccentCaption, type MoneyContext } from './AccentCaption.tsx'
import { AmountInput } from './AmountInput.tsx'
import { BottomSheet } from './BottomSheet.tsx'
import { Button } from './Button.tsx'
import { Field } from './Field.tsx'

export type ItemFormValues = {
  name: string
  /** Cents; 0 for a percent item. */
  amount: number
  /** Percent only for a recurring item whose kind allows a base (ADR-026). */
  amountType: AmountType
  /** Basis points (1000 = 10%); null for a fixed item. */
  percent: number | null
  base: PercentBase | null
  recurring: boolean
  /** Start month, or the month of a one-off. */
  startMonth: Month
  /** Last month (inclusive); null = no end. Always null for a one-off. */
  endMonth: Month | null
  /** Only ever true for a recurring business cost. */
  isOwnerSalary: boolean
  /** "É salário": only ever true for a recurring personal income (ADR-050). */
  isSalary?: boolean
  /** Budget group chosen in "Grupo do plano" (ADR-030); null when the form offers no groups. */
  budgetGroupId: string | null
  /** Debt chosen in "Dívida vinculada" (T16); null = none or no debts offered. */
  debtId: string | null
  /** "Dia do vencimento" of a fixed or other outflow, 1–31; absent = left empty. */
  dueDay?: number
}

/** A choice of "Grupo do plano" or "Dívida vinculada". */
export type ItemFormGroup = { id: string; name: string }

type ItemFormSheetProps = {
  open: boolean
  kind: ItemKind
  /** Sheet title, e.g. "Nova receita do CNPJ". */
  title: string
  /** Month the form starts on. */
  month: Month
  busy?: boolean
  /** Error from saving, shown above the button. */
  error?: string | null
  onSave: (values: ItemFormValues) => void
  onClose: () => void
  /** Budget groups for "Grupo do plano" (fixed and other outflows); omitted or empty = no select. */
  groups?: readonly ItemFormGroup[]
  /** Group selected when the form opens; defaults to the first one. */
  defaultGroupId?: string | null
  /** Open debts for "Dívida vinculada" (fixed and other outflows); omitted or empty = no select. */
  debts?: readonly ItemFormGroup[]
  /** Where the money moves; it changes when "É o pró-labore" is checked. */
  context?: (isOwnerSalary: boolean) => MoneyContext
}

const text = {
  name: 'Nome',
  amount: 'Valor',
  frequency: 'Frequência',
  recurring: 'Todo mês',
  oneOff: 'Só uma vez',
  startMonth: 'Mês inicial',
  oneOffMonth: 'Mês',
  noEnd: 'Sem data de fim',
  endMonth: 'Mês final',
  endHelp: 'Último mês em que o item aparece.',
  ownerSalary: 'É o pró-labore',
  salary: 'É salário',
  salaryHelp: 'Um salário conta na renda pessoal e no plano. Reembolsos e outras entradas não contam.',
  amountType: 'Tipo de valor',
  fixed: 'Fixo',
  percentOf: '% de…',
  percent: 'Percentual',
  percentHelp: 'Ex.: 10 ou 6,5. O valor é calculado todo mês.',
  base: 'Sobre',
  dueDay: 'Dia do vencimento (opcional)',
  dueDayHelp: 'De 1 a 31. Ordena o que falta pagar no Início.',
  group: 'Grupo do plano',
  groupHelp: 'Em qual grupo do planejamento este item conta.',
  debt: 'Dívida vinculada',
  debtHelp: 'Ao pagar o item, o pagamento aparece na dívida.',
  noDebt: 'Nenhuma',
  save: 'Salvar',
  cancel: 'Cancelar',
  errors: {
    name: 'Informe o nome.',
    endBeforeStart: 'O mês final não pode ser antes do mês inicial.',
    percent: 'Informe um percentual entre 0,01 e 100.',
    dueDay: 'Informe um dia entre 1 e 31.',
  },
}

const BASE_LABELS: Record<PercentBase, string> = {
  gross_revenue: 'Receita do CNPJ',
  net_profit: 'Lucro do CNPJ',
  personal_income: 'Renda pessoal',
}

// Months offered in the selects: a window around the month the form opened on.
const MONTHS_BEFORE = 24
const MONTHS_AFTER = 60
const END_MONTHS = 120

function monthRange(from: Month, count: number): Month[] {
  return Array.from({ length: count }, (_, i) => addMonths(from, i))
}

type MonthSelectProps = { label: string; value: Month; options: Month[]; onChange: (month: Month) => void; error?: string; help?: string }

/** Month choice in pt-BR ("mar/2026"); never the browser's date picker. */
function MonthSelect({ label, value, options, onChange, error, help }: MonthSelectProps) {
  const all = options.includes(value) ? options : [value, ...options]
  return (
    <Field label={label} error={error} help={help}>
      {(control) => (
        <select {...control} className="input" value={value} onChange={(event) => onChange(event.target.value)}>
          {all.map((month) => (
            <option key={month} value={month}>
              {monthLabel(month)}
            </option>
          ))}
        </select>
      )}
    </Field>
  )
}

function ItemForm({
  kind,
  title,
  month,
  busy = false,
  error,
  onSave,
  onClose,
  groups = [],
  defaultGroupId,
  debts = [],
  context,
}: Omit<ItemFormSheetProps, 'open'>) {
  const [name, setName] = useState('')
  const [amount, setAmount] = useState(0)
  const [recurring, setRecurring] = useState(true)
  const [startMonth, setStartMonth] = useState(month)
  const [noEnd, setNoEnd] = useState(true)
  const [endMonth, setEndMonth] = useState(month)
  const [isOwnerSalary, setIsOwnerSalary] = useState(false)
  const [isSalary, setIsSalary] = useState(false)
  // Null until the user picks one, so groups that arrive after the form opened still get the default.
  const [pickedGroupId, setGroupId] = useState<string | null>(null)
  const groupId =
    groups.find((group) => group.id === pickedGroupId)?.id ??
    groups.find((group) => group.id === defaultGroupId)?.id ??
    groups[0]?.id ??
    null
  const [debtId, setDebtId] = useState('')
  const [dueDayText, setDueDayText] = useState('')
  const [dueDayError, setDueDayError] = useState<string | undefined>()
  const bases = allowedBases(kind)
  const [amountType, setAmountType] = useState<AmountType>('fixed')
  const [percentText, setPercentText] = useState('')
  const [base, setBase] = useState<PercentBase | null>(bases[bases.length - 1] ?? null)
  const [nameError, setNameError] = useState<string | undefined>()
  const [endError, setEndError] = useState<string | undefined>()
  const [percentError, setPercentError] = useState<string | undefined>()
  const frequencyId = useId()
  const amountTypeId = useId()

  const hasEnd = recurring && !noEnd
  const showOwnerSalary = recurring && kind === 'business_cost'
  const showSalary = recurring && kind === 'personal_income'
  // Only recurring items may be a percent; a one-off is always a fixed amount.
  const canBePercent = recurring && bases.length > 0
  const isPercent = canBePercent && amountType === 'percent'
  const isOutflow = kind === 'fixed' || kind === 'other_outflow'
  const showGroups = isOutflow && groups.length > 0
  const showDebts = isOutflow && debts.length > 0

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const missingName = name.trim() ? undefined : text.errors.name
    const badEnd = hasEnd && compareMonths(endMonth, startMonth) < 0 ? text.errors.endBeforeStart : undefined
    const percent = isPercent ? parsePercent(percentText) : null
    const badPercent = isPercent && percent === null ? text.errors.percent : undefined
    const typedDay = isOutflow ? dueDayText.trim() : ''
    const dueDay = /^\d{1,2}$/.test(typedDay) ? Number(typedDay) : 0
    const badDueDay = typedDay && (dueDay < 1 || dueDay > 31) ? text.errors.dueDay : undefined
    setDueDayError(badDueDay)
    setNameError(missingName)
    setEndError(badEnd)
    setPercentError(badPercent)
    if (missingName || badEnd || badPercent || badDueDay) return
    onSave({
      name: name.trim(),
      amount: isPercent ? 0 : amount,
      amountType: isPercent ? 'percent' : 'fixed',
      percent,
      base: isPercent ? base : null,
      recurring,
      startMonth,
      endMonth: hasEnd ? endMonth : null,
      isOwnerSalary: showOwnerSalary && isOwnerSalary,
      ...(showSalary && isSalary && { isSalary: true }),
      budgetGroupId: showGroups ? groupId : null,
      debtId: showDebts && debts.some((debt) => debt.id === debtId) ? debtId : null,
      ...(typedDay && { dueDay }),
    })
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
        {context && <AccentCaption {...context(showOwnerSalary && isOwnerSalary)} />}
        <Field label={text.name} error={nameError}>
          {(control) => (
            <input
              {...control}
              className="input"
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        {canBePercent && (
          <div className="field">
            <span id={amountTypeId} className="field__label">
              {text.amountType}
            </span>
            <div role="radiogroup" aria-labelledby={amountTypeId} className="segmented">
              {(
                [
                  { value: 'fixed', label: text.fixed },
                  { value: 'percent', label: text.percentOf },
                ] as const
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={amountType === option.value}
                  className="segmented__option"
                  onClick={() => setAmountType(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {isPercent ? (
          <>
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
            <Field label={text.base}>
              {(control) => (
                <select
                  {...control}
                  className="input"
                  value={base ?? ''}
                  onChange={(event) => setBase(event.target.value as PercentBase)}
                >
                  {bases.map((option) => (
                    <option key={option} value={option}>
                      {BASE_LABELS[option]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </>
        ) : (
          <AmountInput label={text.amount} value={amount} onChange={setAmount} />
        )}

        <div className="field">
          <span id={frequencyId} className="field__label">
            {text.frequency}
          </span>
          <div role="radiogroup" aria-labelledby={frequencyId} className="segmented">
            {[
              { value: true, label: text.recurring },
              { value: false, label: text.oneOff },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                role="radio"
                aria-checked={recurring === option.value}
                className="segmented__option"
                onClick={() => setRecurring(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <MonthSelect
          label={recurring ? text.startMonth : text.oneOffMonth}
          value={startMonth}
          options={monthRange(addMonths(month, -MONTHS_BEFORE), MONTHS_BEFORE + MONTHS_AFTER + 1)}
          onChange={setStartMonth}
        />

        {recurring && (
          <label className="check">
            <input type="checkbox" checked={noEnd} onChange={(event) => setNoEnd(event.target.checked)} />
            {text.noEnd}
          </label>
        )}
        {hasEnd && (
          <MonthSelect
            label={text.endMonth}
            value={endMonth}
            options={monthRange(startMonth, END_MONTHS + 1)}
            onChange={setEndMonth}
            error={endError}
            help={text.endHelp}
          />
        )}

        {isOutflow && (
          <Field label={text.dueDay} help={text.dueDayHelp} error={dueDayError}>
            {(control) => (
              <input
                {...control}
                className="input num"
                inputMode="numeric"
                autoComplete="off"
                maxLength={2}
                value={dueDayText}
                onChange={(event) => setDueDayText(event.target.value)}
              />
            )}
          </Field>
        )}

        {showGroups && (
          <Field label={text.group} help={text.groupHelp}>
            {(control) => (
              <select
                {...control}
                className="input"
                value={groupId ?? ''}
                onChange={(event) => setGroupId(event.target.value)}
              >
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}

        {showDebts && (
          <Field label={text.debt} help={text.debtHelp}>
            {(control) => (
              <select {...control} className="input" value={debtId} onChange={(event) => setDebtId(event.target.value)}>
                <option value="">{text.noDebt}</option>
                {debts.map((debt) => (
                  <option key={debt.id} value={debt.id}>
                    {debt.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}

        {showOwnerSalary && (
          <label className="check">
            <input type="checkbox" checked={isOwnerSalary} onChange={(event) => setIsOwnerSalary(event.target.checked)} />
            {text.ownerSalary}
          </label>
        )}

        {showSalary && (
          <div className="field">
            <label className="check">
              <input type="checkbox" checked={isSalary} onChange={(event) => setIsSalary(event.target.checked)} />
              {text.salary}
            </label>
            <p className="field__help">{text.salaryHelp}</p>
          </div>
        )}

        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
      </form>
    </BottomSheet>
  )
}

/**
 * New item form in a sheet: Nome, Tipo de valor (Fixo / % de… for recurring items whose kind
 * allows a base, ADR-026), Valor or Percentual + Sobre, Frequência, Mês inicial, "Sem data de fim"
 * (on by default → end month null) revealing Mês final, "Dia do vencimento" and "Grupo do plano" for fixed
 * and other outflows, the latter when groups are given (ADR-030), "Dívida vinculada" for the same outflows when debts are given (T16), and "É o pró-labore" for business costs only.
 */
export function ItemFormSheet({ open, ...props }: ItemFormSheetProps) {
  if (!open) return null
  return <ItemForm {...props} />
}

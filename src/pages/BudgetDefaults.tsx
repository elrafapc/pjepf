// Mais › Planejamento padrão (SCREENS.md §6, T14b, ADR-030): each budget group's default as a %
// (one decimal) or an amount, with the other unit computed from the selected month's base and
// the total against that base; add, rename and archive groups of items. Months without their own
// values follow these defaults. The daily envelope is Dia a dia's default.

import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  archiveBudgetGroup,
  createBudgetGroup,
  listBudgetGroups,
  renameBudgetGroup,
  saveGroupDefaults,
} from '../data/budget.ts'
import { getCurrentHousehold, type Household } from '../data/household.ts'
import { getMonth } from '../data/monthEntries.ts'
import {
  activeGroups,
  allocatedCents,
  formatShare,
  isBuiltInKind,
  parseTenthPercent,
  shareOf,
  tenthNumber,
  totalShare,
  type BudgetGroup,
  type BudgetValue,
  type BudgetValueType,
} from '../domain/budget.ts'
import { personalIncome } from '../domain/business.ts'
import { currentMonth, monthLabel, type Month } from '../domain/month.ts'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { Field } from '../ui/Field.tsx'
import { centsFromInput, formatAmount } from '../ui/format.ts'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { ChevronLeftIcon, PlusIcon } from '../ui/icons.tsx'
import { MonthPicker } from '../ui/MonthPicker.tsx'

const text = {
  title: 'Planejamento padrão',
  back: 'Mais',
  loading: 'Carregando…',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  loadError: 'Não foi possível carregar o planejamento.',
  retry: 'Tentar de novo',
  intro: 'Quanto vai para cada grupo, em % da renda pessoal ou em R$. Vale para os meses sem valores próprios.',
  base: (month: string, amount: string) => `Base de ${month}: ${amount}`,
  form: 'Valores padrão',
  unit: (name: string) => `Unidade de ${name}`,
  percentLabel: (name: string) => `${name} em %`,
  amountLabel: (name: string) => `${name} em R$`,
  equals: (value: string) => `= ${value}`,
  invalid: 'Use um número de 0 a 100, com até uma casa decimal.',
  total: (share: string, base: string) => `Total ${share} de ${base}`,
  totalHelp: 'Com valores em R$, o total muda conforme a renda do mês.',
  edit: (name: string) => `Editar ${name}`,
  editShort: 'Editar',
  add: 'Adicionar grupo',
  newGroup: 'Novo grupo',
  name: 'Nome',
  groupForm: 'Grupo do planejamento',
  nameError: 'Informe o nome.',
  defaultValue: 'Valor padrão',
  archive: 'Arquivar grupo',
  archiveHelp: 'O grupo some dos meses; os itens dele passam para Fixos ou Outros.',
  builtIn: 'Este grupo não pode ser arquivado.',
  save: 'Salvar',
  saved: 'Planejamento salvo.',
  saveError: 'Não foi possível salvar. Tente novamente.',
}

type Loaded = { household: Household | null; groups: BudgetGroup[] }

export default function BudgetDefaults() {
  const money = useMoneyText()
  // undefined = loading; null = failed
  const [loaded, setLoaded] = useState<Loaded | null | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [month, setMonth] = useState<Month>(currentMonth)
  const [base, setBase] = useState<{ month: Month; cents: number } | null>(null)

  useEffect(() => {
    let active = true
    Promise.all([getCurrentHousehold(), listBudgetGroups()]).then(
      ([household, groups]) => active && setLoaded({ household, groups }),
      () => active && setLoaded(null),
    )
    return () => {
      active = false
    }
  }, [attempt])

  useEffect(() => {
    let active = true
    getMonth(month).then(
      (items) => active && setBase({ month, cents: personalIncome(items) }),
      () => active && setBase({ month, cents: 0 }),
    )
    return () => {
      active = false
    }
  }, [month])

  const reload = () => setAttempt((value) => value + 1)

  let body
  if (loaded === undefined) {
    body = <p className="t-body tone-neutral">{text.loading}</p>
  } else if (loaded === null) {
    body = (
      <div role="alert" className="month-screen">
        <p className="t-body">{text.loadError}</p>
        <Button
          variant="secondary"
          onClick={() => {
            setLoaded(undefined)
            reload()
          }}
        >
          {text.retry}
        </Button>
      </div>
    )
  } else if (loaded.household === null) {
    body = <p className="t-body">{text.noHousehold}</p>
  } else {
    const baseCents = base?.month === month ? base.cents : 0
    body = (
      <>
        <MonthPicker month={month} onChange={setMonth} />
        <Card>
          <p className="t-body tone-neutral">{text.intro}</p>
          <p className="t-label num">{text.base(monthLabel(month), money(baseCents))}</p>
          <DefaultsForm
            // A fresh form after groups change (added, renamed, archived).
            key={loaded.groups.map((group) => `${group.id}:${group.name}:${group.archived}`).join('|')}
            householdId={loaded.household.id}
            groups={loaded.groups}
            baseCents={baseCents}
            onGroupsChanged={reload}
          />
        </Card>
      </>
    )
  }

  return (
    <div className="month-screen">
      <Link to="/mais" className="back-link">
        <ChevronLeftIcon size={20} />
        {text.back}
      </Link>
      <h1 className="t-title">{text.title}</h1>
      {body}
    </div>
  )
}

type DefaultsFormProps = {
  householdId: string
  groups: BudgetGroup[]
  baseCents: number
  onGroupsChanged: () => void
}

function DefaultsForm({ householdId, groups, baseCents, onGroupsChanged }: DefaultsFormProps) {
  const money = useMoneyText()
  const active = activeGroups(groups)
  const [values, setValues] = useState<Record<string, BudgetValue>>(() =>
    Object.fromEntries(active.map((group) => [group.id, group.defaultValue])),
  )
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<'saved' | 'error' | null>(null)
  const [editing, setEditing] = useState<BudgetGroup | null>(null)
  const [adding, setAdding] = useState(false)

  const invalid = Object.values(drafts).some((draft) => parseTenthPercent(draft) === null)
  const total = active.reduce((sum, group) => sum + allocatedCents(values[group.id] ?? group.defaultValue, baseCents), 0)

  function setValue(groupId: string, value: BudgetValue) {
    setValues((current) => ({ ...current, [groupId]: value }))
  }

  function clearDraft(groupId: string) {
    setDrafts((current) => {
      const next = { ...current }
      delete next[groupId]
      return next
    })
  }

  async function run(action: () => Promise<unknown>, after?: () => void): Promise<boolean> {
    if (busy) return false
    setBusy(true)
    setStatus(null)
    try {
      await action()
      after?.()
      return true
    } catch {
      setStatus('error')
      return false
    } finally {
      setBusy(false)
    }
  }

  function afterGroupChange() {
    setEditing(null)
    setAdding(false)
    onGroupsChanged()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (invalid) return
    const defaults = active.map((group) => ({ groupId: group.id, value: values[group.id] ?? group.defaultValue }))
    void run(
      () => saveGroupDefaults(defaults),
      () => setStatus('saved'),
    )
  }

  return (
    <>
      <form className="item-form" aria-label={text.form} noValidate onSubmit={handleSubmit}>
        <ul className="item-list budget-list">
          {active.map((group) => (
            <DefaultRow
              key={group.id}
              group={group}
              value={values[group.id] ?? group.defaultValue}
              draft={drafts[group.id]}
              baseCents={baseCents}
              onType={(type) => {
                const current = values[group.id] ?? group.defaultValue
                if (type === current.type) return
                clearDraft(group.id)
                const allocated = allocatedCents(current, baseCents)
                setValue(
                  group.id,
                  type === 'amount' ? { type, value: allocated } : { type, value: shareOf(allocated, baseCents) },
                )
              }}
              onPercent={(raw) => {
                setDrafts((current) => ({ ...current, [group.id]: raw }))
                const basisPoints = parseTenthPercent(raw)
                if (basisPoints !== null) setValue(group.id, { type: 'percent', value: basisPoints })
              }}
              onAmount={(cents) => setValue(group.id, { type: 'amount', value: cents })}
              onEdit={() => {
                setStatus(null)
                setEditing(group)
              }}
            />
          ))}
        </ul>
        <div>
          <p className="t-heading num" aria-live="polite">
            {text.total(formatShare(totalShare(total, baseCents)), money(baseCents))}
          </p>
          <p className="t-caption tone-neutral">{text.totalHelp}</p>
        </div>
        {status === 'error' && !editing && !adding && (
          <p className="field__error" role="alert">
            {text.saveError}
          </p>
        )}
        {status === 'saved' && (
          <p className="t-caption tone-neutral" role="status">
            {text.saved}
          </p>
        )}
        <Button type="submit" block disabled={busy || invalid}>
          {text.save}
        </Button>
      </form>

      <Button
        variant="ghost"
        disabled={busy}
        onClick={() => {
          setStatus(null)
          setAdding(true)
        }}
      >
        <PlusIcon size={20} />
        {text.add}
      </Button>

      <BottomSheet open={editing !== null} title={editing ? text.edit(editing.name) : ''} onClose={() => setEditing(null)}>
        {editing && (
          <GroupSheet
            initialName={editing.name}
            busy={busy}
            error={status === 'error' ? text.saveError : null}
            onSave={(name) => void run(() => renameBudgetGroup(editing.id, name), afterGroupChange)}
          >
            {isBuiltInKind(editing.kind) ? (
              <p className="t-caption tone-neutral">{text.builtIn}</p>
            ) : (
              <>
                <Button
                  variant="ghost"
                  block
                  disabled={busy}
                  onClick={() => void run(() => archiveBudgetGroup(editing.id), afterGroupChange)}
                >
                  {text.archive}
                </Button>
                <p className="t-caption tone-neutral">{text.archiveHelp}</p>
              </>
            )}
          </GroupSheet>
        )}
      </BottomSheet>

      <BottomSheet open={adding} title={text.newGroup} onClose={() => setAdding(false)}>
        <GroupSheet
          initialName=""
          withValue
          baseCents={baseCents}
          busy={busy}
          error={status === 'error' ? text.saveError : null}
          onSave={(name, value) =>
            void run(() => createBudgetGroup(householdId, { name, defaultValue: value ?? { type: 'percent', value: 0 } }), afterGroupChange)
          }
        />
      </BottomSheet>
    </>
  )
}

type DefaultRowProps = {
  group: BudgetGroup
  value: BudgetValue
  draft: string | undefined
  baseCents: number
  onType: (type: BudgetValueType) => void
  onPercent: (raw: string) => void
  onAmount: (cents: number) => void
  onEdit: () => void
}

function DefaultRow({ group, value, draft, baseCents, onType, onPercent, onAmount, onEdit }: DefaultRowProps) {
  const money = useMoneyText()
  const unitId = useId()
  const allocated = allocatedCents(value, baseCents)
  const badPercent = draft !== undefined && parseTenthPercent(draft) === null
  return (
    <li className="budget-row" aria-label={group.name}>
      <div className="budget-row__head">
        <span className="budget-row__name">{group.name}</span>
        <Button variant="ghost" aria-label={text.edit(group.name)} onClick={onEdit}>
          {text.editShort}
        </Button>
      </div>
      <ValueEditor
        name={group.name}
        unitId={unitId}
        value={value}
        draft={draft}
        onType={onType}
        onPercent={onPercent}
        onAmount={onAmount}
        aside={
          <span className="t-label num tone-neutral">
            {text.equals(value.type === 'percent' ? money(allocated) : formatShare(shareOf(allocated, baseCents)))}
          </span>
        }
      />
      {badPercent && (
        <p className="field__error" role="alert">
          {text.invalid}
        </p>
      )}
    </li>
  )
}

type ValueEditorProps = {
  name: string
  unitId: string
  value: BudgetValue
  draft: string | undefined
  onType: (type: BudgetValueType) => void
  onPercent: (raw: string) => void
  onAmount: (cents: number) => void
  aside?: ReactNode
}

/** Segmented "%" | "R$" and the value in that unit. */
function ValueEditor({ name, unitId, value, draft, onType, onPercent, onAmount, aside }: ValueEditorProps) {
  return (
    <div className="budget-edit__inputs">
      <div role="radiogroup" aria-label={text.unit(name)} id={unitId} className="segmented">
        {(
          [
            { type: 'percent', label: '%' },
            { type: 'amount', label: 'R$' },
          ] as const
        ).map((option) => (
          <button
            key={option.type}
            type="button"
            role="radio"
            aria-checked={value.type === option.type}
            className="segmented__option"
            onClick={() => onType(option.type)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="budget-edit__input">
        {value.type === 'percent' ? (
          <input
            className="input num"
            inputMode="decimal"
            autoComplete="off"
            aria-label={text.percentLabel(name)}
            value={draft ?? tenthNumber(value.value)}
            onChange={(event) => onPercent(event.target.value)}
          />
        ) : (
          <input
            className="input num"
            inputMode="numeric"
            autoComplete="off"
            aria-label={text.amountLabel(name)}
            value={formatAmount(value.value)}
            onChange={(event) => onAmount(centsFromInput(event.target.value))}
          />
        )}
        {aside}
      </div>
    </div>
  )
}

type GroupSheetProps = {
  initialName: string
  /** Ask for the default value too (a new group). */
  withValue?: boolean
  baseCents?: number
  busy: boolean
  error: string | null
  onSave: (name: string, value: BudgetValue | null) => void
  children?: ReactNode
}

/** Name (and, for a new group, its default) with one "Salvar". */
function GroupSheet({ initialName, withValue = false, baseCents = 0, busy, error, onSave, children }: GroupSheetProps) {
  const money = useMoneyText()
  const [name, setName] = useState(initialName)
  const [nameError, setNameError] = useState<string | undefined>()
  const [value, setValue] = useState<BudgetValue>({ type: 'percent', value: 0 })
  const [draft, setDraft] = useState<string | undefined>()
  const unitId = useId()
  const badPercent = draft !== undefined && parseTenthPercent(draft) === null

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const missing = name.trim() ? undefined : text.nameError
    setNameError(missing)
    if (missing || badPercent) return
    onSave(name.trim(), withValue ? value : null)
  }

  return (
    <form className="item-form" aria-label={text.groupForm} noValidate onSubmit={handleSubmit}>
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
      {withValue && (
        <div className="field">
          <span className="field__label">{text.defaultValue}</span>
          <ValueEditor
            name={name.trim() || text.newGroup}
            unitId={unitId}
            value={value}
            draft={draft}
            onType={(type) => {
              setDraft(undefined)
              setValue({ type, value: 0 })
            }}
            onPercent={(raw) => {
              setDraft(raw)
              const basisPoints = parseTenthPercent(raw)
              if (basisPoints !== null) setValue({ type: 'percent', value: basisPoints })
            }}
            onAmount={(cents) => setValue({ type: 'amount', value: cents })}
            aside={
              <span className="t-label num tone-neutral">
                {text.equals(
                  value.type === 'percent'
                    ? money(allocatedCents(value, baseCents))
                    : formatShare(shareOf(value.value, baseCents)),
                )}
              </span>
            }
          />
          {badPercent && (
            <p className="field__error" role="alert">
              {text.invalid}
            </p>
          )}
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
      {children}
    </form>
  )
}

// Mais › Categorias (SCREENS.md §6): the household's categories, shared by daily spending and
// cards. Create, rename, archive (and bring back). Archived categories leave the "+ Gasto"
// chips but stay on past transactions, so nothing is ever deleted.

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  archiveCategory,
  createCategory,
  DuplicateCategoryError,
  listCategories,
  renameCategory,
  setCategoryNecessity,
  unarchiveCategory,
  type Category,
} from '../data/categories.ts'
import { getCurrentHousehold, type Household } from '../data/household.ts'
import { NecessityControl } from '../components/NecessityControl.tsx'
import { useRetry } from '../components/useRetry.ts'
import type { Necessity } from '../domain/necessity.ts'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { Field } from '../ui/Field.tsx'
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from '../ui/icons.tsx'

const text = {
  title: 'Categorias',
  back: 'Mais',
  intro: 'Usadas nos gastos do dia a dia e nos cartões.',
  necessityHelp:
    'Marque o que é essencial e o que é supérfluo. Isso alimenta Relatórios → Onde economizar.',
  loading: 'Carregando…',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  loadError: 'Não foi possível carregar as categorias.',
  retry: 'Tentar de novo',
  active: 'Ativas',
  archived: 'Arquivadas',
  archivedHelp: 'Não aparecem no "+ Gasto", mas continuam nos gastos antigos.',
  empty: 'Nenhuma categoria ainda.',
  add: 'Nova categoria',
  edit: (name: string) => `Editar ${name}`,
  editTitle: 'Editar categoria',
  name: 'Nome',
  save: 'Salvar',
  cancel: 'Cancelar',
  archive: 'Arquivar',
  unarchive: 'Reativar',
  unarchiveLabel: (name: string) => `Reativar ${name}`,
  errors: {
    name: 'Informe o nome.',
    duplicate: 'Já existe uma categoria com esse nome.',
    save: 'Não foi possível salvar. Tente novamente.',
    classify: 'Não foi possível salvar a classificação. Tente novamente.',
  },
}

type Sheet = { kind: 'new' } | { kind: 'edit'; category: Category }

export default function Categories() {
  // undefined = loading; null = failed
  const [household, setHousehold] = useState<Household | null | undefined>(undefined)
  const [categories, setCategories] = useState<Category[] | null | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)
  // A failed load is asked again (offline, a deploy racing a migration).
  const attempt = useRetry(categories === null)

  useEffect(() => {
    let active = true
    Promise.all([getCurrentHousehold(), listCategories({ includeArchived: true })]).then(
      ([currentHousehold, list]) => {
        if (!active) return
        setHousehold(currentHousehold)
        setCategories(list)
      },
      () => active && setCategories(null),
    )
    return () => {
      active = false
    }
  }, [version, attempt])

  const reload = () => setVersion((value) => value + 1)

  function open(next: Sheet) {
    setError(null)
    setSheet(next)
  }

  /** Saves a classification on change; the row shows it at once and goes back if the save fails. */
  async function classify(category: Category, necessity: Necessity) {
    setError(null)
    const show = (value: Necessity) =>
      setCategories((list) => list?.map((c) => (c.id === category.id ? { ...c, necessity: value } : c)))
    show(necessity)
    try {
      await setCategoryNecessity(category.id, necessity)
    } catch {
      show(category.necessity)
      setError(text.errors.classify)
    }
  }

  /** Runs one save at a time; closes the sheet and reloads when it worked. */
  async function run(action: () => Promise<unknown>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      setSheet(null)
      reload()
    } catch (failure) {
      setError(failure instanceof DuplicateCategoryError ? text.errors.duplicate : text.errors.save)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  let body
  if (categories === null) {
    body = (
      <div role="alert" className="month-screen">
        <p className="t-body">{text.loadError}</p>
        <Button
          variant="secondary"
          onClick={() => {
            setCategories(undefined)
            reload()
          }}
        >
          {text.retry}
        </Button>
      </div>
    )
  } else if (categories === undefined || household === undefined) {
    body = <p className="t-body tone-neutral">{text.loading}</p>
  } else if (household === null) {
    body = <p className="t-body">{text.noHousehold}</p>
  } else {
    const active = categories.filter((category) => !category.archived)
    const archived = categories.filter((category) => category.archived)
    body = (
      <>
        <p className="t-body tone-neutral">{text.intro}</p>
        <p className="t-caption tone-neutral">{text.necessityHelp}</p>
        {error && !sheet && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <Card title={text.active}>
          {active.length === 0 ? (
            <p className="card__empty">{text.empty}</p>
          ) : (
            <ul className="item-list">
              {active.map((category) => (
                <li key={category.id} className="category-item">
                  <button
                    type="button"
                    className="category-row"
                    aria-label={text.edit(category.name)}
                    onClick={() => open({ kind: 'edit', category })}
                  >
                    <span className="category-row__name">{category.name}</span>
                    <ChevronRightIcon size={20} />
                  </button>
                  <NecessityControl
                    name={category.name}
                    value={category.necessity}
                    onChange={(value) => void classify(category, value)}
                  />
                </li>
              ))}
            </ul>
          )}
          <Button variant="ghost" disabled={busy} onClick={() => open({ kind: 'new' })}>
            <PlusIcon size={20} />
            {text.add}
          </Button>
        </Card>

        {archived.length > 0 && (
          <Card title={text.archived}>
            <p className="card__note tone-neutral">{text.archivedHelp}</p>
            <ul className="item-list">
              {archived.map((category) => (
                <li key={category.id} className="category-item">
                  <div className="category-row category-row--archived">
                    <span className="category-row__name">{category.name}</span>
                    <Button
                      variant="ghost"
                      aria-label={text.unarchiveLabel(category.name)}
                      disabled={busy}
                      onClick={() => void run(() => unarchiveCategory(category.id))}
                    >
                      {text.unarchive}
                    </Button>
                  </div>
                  <NecessityControl
                    name={category.name}
                    value={category.necessity}
                    onChange={(value) => void classify(category, value)}
                  />
                </li>
              ))}
            </ul>
          </Card>
        )}

        {sheet && (
          <CategorySheet
            key={sheet.kind === 'edit' ? sheet.category.id : 'new'}
            title={sheet.kind === 'edit' ? text.editTitle : text.add}
            initialName={sheet.kind === 'edit' ? sheet.category.name : ''}
            busy={busy}
            error={error}
            onClose={() => setSheet(null)}
            onSave={(name) =>
              void run(() =>
                sheet.kind === 'edit' ? renameCategory(sheet.category.id, name) : createCategory(household.id, name),
              )
            }
            onArchive={
              sheet.kind === 'edit' ? () => void run(() => archiveCategory(sheet.category.id)) : undefined
            }
          />
        )}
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

type CategorySheetProps = {
  title: string
  initialName: string
  busy: boolean
  error: string | null
  onClose: () => void
  onSave: (name: string) => void
  /** Only when editing. */
  onArchive?: () => void
}

function CategorySheet({ title, initialName, busy, error, onClose, onSave, onArchive }: CategorySheetProps) {
  const [name, setName] = useState(initialName)
  const [nameError, setNameError] = useState<string | undefined>()

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) return setNameError(text.errors.name)
    setNameError(undefined)
    onSave(name.trim())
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
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" block disabled={busy}>
          {text.save}
        </Button>
        {onArchive && (
          <Button variant="ghost" block className="btn--danger" disabled={busy} onClick={onArchive}>
            {text.archive}
          </Button>
        )}
      </form>
    </BottomSheet>
  )
}

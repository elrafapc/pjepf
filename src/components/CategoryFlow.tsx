// Donut and legend of spending by category, shared by Início ("Para onde foi o dinheiro") and
// Relatórios → Ano, so both group the same way: the top categories by name and "Demais categorias (N)"
// in a neutral color, a row that opens the categories inside it (ADR-039, ADR-052).

import { useId, useState } from 'react'
import { formatShare, shareOf } from '../domain/budget.ts'
import type { CategorySlice } from '../domain/reports.ts'
import { Donut } from '../ui/Donut.tsx'
import { Money } from '../ui/Money.tsx'

const CATEGORY_COLORS = [1, 2, 3, 4, 5, 6].map((n) => `var(--chart-${n})`)
// Six chart colors go to the top categories; the bucket of the others is a warm neutral, apart
// from the grays that a category such as "Outros" may get.
const OTHER_CATEGORIES_COLOR = 'var(--chart-rest)'

const text = {
  noCategory: 'Categoria removida',
  otherCategories: (count: number) => `Demais categorias (${count})`,
}

type CategoryFlowProps = {
  slices: readonly CategorySlice[]
  /** Name of a category by id. */
  nameOf: (id: string) => string | undefined
  /** Written above the total in the donut. */
  centerLabel: string
  /** Accessible name of the legend. */
  listLabel: string
}

export function CategoryFlow({ slices, nameOf, centerLabel, listLabel }: CategoryFlowProps) {
  const entries = slices.map((slice, index) =>
    slice.categoryId === null
      ? {
          key: 'rest',
          cents: slice.cents,
          name: text.otherCategories(slice.grouped.length),
          color: OTHER_CATEGORIES_COLOR,
          grouped: slice.grouped.map((c) => ({ key: c.categoryId, cents: c.cents, name: nameOf(c.categoryId) ?? text.noCategory })),
        }
      : {
          key: slice.categoryId,
          cents: slice.cents,
          name: nameOf(slice.categoryId) ?? text.noCategory,
          color: CATEGORY_COLORS[index % CATEGORY_COLORS.length]!,
          grouped: null,
        },
  )
  const total = entries.reduce((sum, entry) => sum + entry.cents, 0)

  return (
    <div className="flow">
      <Donut label={centerLabel} slices={entries} />
      <ul className="legend" aria-label={listLabel}>
        {entries.map((entry) =>
          entry.grouped ? (
            <GroupedLegendRow key={entry.key} name={entry.name} cents={entry.cents} color={entry.color} grouped={entry.grouped} total={total} />
          ) : (
            <li key={entry.key} className="legend__row">
              <LegendLine {...entry} total={total} />
            </li>
          ),
        )}
      </ul>
    </div>
  )
}

type LegendEntry = { name: string; cents: number; color?: string; total: number }

function LegendLine({ name, cents, color, total }: LegendEntry) {
  return (
    <>
      <span className="swatch" style={{ background: color }} aria-hidden="true" />
      <span className="legend__name t-body">{name}</span>
      <span className="t-caption tone-neutral num">{formatShare(shareOf(cents, total))}</span>
      <Money cents={cents} />
    </>
  )
}

/** The bucket's legend row: a button that lists the categories inside it. Shares are of all spending. */
function GroupedLegendRow({ grouped, ...entry }: LegendEntry & { grouped: { key: string; name: string; cents: number }[] }) {
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  return (
    <li>
      <button
        type="button"
        className="legend__row legend__toggle"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setExpanded(!expanded)}
      >
        <LegendLine {...entry} />
        <span className="tone-neutral" aria-hidden="true">
          {expanded ? '▴' : '▾'}
        </span>
      </button>
      <ul id={listId} className="legend__grouped" aria-label={entry.name} hidden={!expanded}>
        {grouped.map((category) => (
          <li key={category.key} className="legend__row">
            <LegendLine name={category.name} cents={category.cents} total={entry.total} />
          </li>
        ))}
      </ul>
    </li>
  )
}

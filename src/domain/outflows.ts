// Outflow totals of a month (SCREENS.md §2, "Saídas"). Pure: works on the items buildMonth returns.
//
//   planned = every outflow of the kind in the month
//   paid    = those marked paid
//   to pay  = planned − paid

import type { EntryStatus, ItemKind, OutflowGroup } from './recurrence.ts'

export type OutflowKind = Extract<ItemKind, 'fixed' | 'other_outflow'>
export const OUTFLOW_KINDS: readonly OutflowKind[] = ['fixed', 'other_outflow']

export type OutflowItem = { kind: ItemKind; amountCents: number; status: EntryStatus }
export type OutflowTotals = { plannedCents: number; paidCents: number; toPayCents: number }

export function isOutflow(item: Pick<OutflowItem, 'kind'>): boolean {
  return (OUTFLOW_KINDS as readonly ItemKind[]).includes(item.kind)
}

/** An outflow's budget group (ADR-026): its own, else by kind (fixed → fixed, other_outflow → other). */
export function outflowGroup(item: { kind: ItemKind; budgetGroup: OutflowGroup | null }): OutflowGroup {
  return item.budgetGroup ?? (item.kind === 'fixed' ? 'fixed' : 'other')
}

/** Totals of the given outflow kinds (default: all of them); other kinds are ignored. */
export function outflowTotals(
  items: readonly OutflowItem[],
  kinds: readonly OutflowKind[] = OUTFLOW_KINDS,
): OutflowTotals {
  let plannedCents = 0
  let paidCents = 0
  for (const item of items) {
    if (!(kinds as readonly ItemKind[]).includes(item.kind)) continue
    plannedCents += item.amountCents
    if (item.status === 'done') paidCents += item.amountCents
  }
  return { plannedCents, paidCents, toPayCents: plannedCents - paidCents }
}

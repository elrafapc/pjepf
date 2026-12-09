// Month close (T15). Pure: everything comes from the arguments.
//
//   still unpaid = outflow items of the month not marked paid (count + total)
//   missing      = max(savings planned − savings already transferred, 0)
//   leftover     = max(economic balance, 0): what the month earned beyond its whole plan
//   suggested    = missing + leftover (what "Mover para caixinha" proposes; the user may edit it)
//
// Closing only flags the month and optionally moves that suggestion into a savings box; it never
// changes the budget or the projection (ADR-027, ADR-025).

import { isOutflow } from './outflows.ts'
import type { EntryStatus, ItemKind } from './recurrence.ts'

export type CloseItem = { kind: ItemKind; amountCents: number; status: EntryStatus }

export type Unpaid = { count: number; totalCents: number }

/** Outflow items still pending (fixed expenses and other outflows). */
export function unpaidItems(items: readonly CloseItem[]): Unpaid {
  const pending = items.filter((item) => isOutflow(item) && item.status === 'pending')
  return { count: pending.length, totalCents: pending.reduce((total, item) => total + item.amountCents, 0) }
}

export type CloseSuggestionInput = {
  savingsPlannedCents: number
  savingsTransferredCents: number
  economicBalanceCents: number
}

export type CloseSuggestion = {
  /** Planned savings not yet transferred (never below 0). */
  missingSavingsCents: number
  /** Economic balance beyond the plan (never below 0). */
  leftoverCents: number
  suggestedCents: number
}

export function closeSuggestion(input: CloseSuggestionInput): CloseSuggestion {
  const missingSavingsCents = Math.max(input.savingsPlannedCents - input.savingsTransferredCents, 0)
  const leftoverCents = Math.max(input.economicBalanceCents, 0)
  return { missingSavingsCents, leftoverCents, suggestedCents: missingSavingsCents + leftoverCents }
}

export type CloseBox = { id: string; name: string; balanceCents: number; goalCents: number | null }

/** The name of the box that receives surplus (matched ignoring case and spaces). */
export const SURPLUS_BOX_NAME = 'Excedente'

/**
 * Box preselected in the close sheet: the first one below its goal, else the "Excedente" box, else
 * the first one. Null when there are no boxes. Boxes are taken in the order given.
 */
export function defaultCloseBox(boxes: readonly CloseBox[]): CloseBox | null {
  const belowGoal = boxes.find((box) => box.goalCents !== null && box.goalCents > 0 && box.balanceCents < box.goalCents)
  if (belowGoal) return belowGoal
  const surplus = boxes.find((box) => box.name.trim().toLowerCase() === SURPLUS_BOX_NAME.toLowerCase())
  return surplus ?? boxes[0] ?? null
}

/** The amount to move is more than checking holds. */
export function exceedsChecking(amountCents: number, checkingBalanceCents: number): boolean {
  return amountCents > Math.max(checkingBalanceCents, 0)
}

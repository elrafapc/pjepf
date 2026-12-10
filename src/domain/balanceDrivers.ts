// "Por que seu saldo está assim" (P-2a, ADR-044): what pulls the month away from its plan. Pure.
//
//   a group (not savings) whose planned amount passes its allocation: impact = planned − allocated
//   Poupança allocated below its default (the target):                impact = allocated − target
//
// Largest impact in R$ first, whatever its sign. A month without a positive base has no shares to
// compare, so no drivers.

import { shareOf, type Budget } from './budget.ts'

export const TOP_DRIVERS = 3

export type BalanceDriver = {
  groupId: string
  name: string
  /** 'over': planned passes what the plan allocates. 'savings': savings allocated below target. */
  type: 'over' | 'savings'
  /** The plan's share of the base: the group's allocation, or the savings target (basis points). */
  planShare: number
  /** What the month has instead: the planned share, or the savings allocation (basis points). */
  monthShare: number
  /** Signed cents: + planned above the allocation, − savings short of the target. */
  impactCents: number
}

export function balanceDrivers(budget: Budget, limit = TOP_DRIVERS): BalanceDriver[] {
  const base = budget.baseCents
  if (base <= 0) return []
  const drivers: BalanceDriver[] = []
  for (const row of budget.rows) {
    const { id: groupId, name, kind } = row.group
    if (kind === 'savings') {
      if (!row.belowTarget) continue
      drivers.push({
        groupId,
        name,
        type: 'savings',
        planShare: shareOf(row.defaultAllocatedCents, base),
        monthShare: shareOf(row.allocatedCents, base),
        impactCents: row.allocatedCents - row.defaultAllocatedCents,
      })
    } else if (row.over) {
      drivers.push({
        groupId,
        name,
        type: 'over',
        planShare: shareOf(row.allocatedCents, base),
        monthShare: shareOf(row.plannedCents, base),
        impactCents: row.plannedCents - row.allocatedCents,
      })
    }
  }
  return drivers.sort((a, b) => Math.abs(b.impactCents) - Math.abs(a.impactCents)).slice(0, limit)
}

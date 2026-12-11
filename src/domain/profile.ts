// "Perfil de renda" (T16g, ADR-051): how the household earns decides whether the CNPJ parts of the
// app are shown and counted.

import type { IncomeProfile } from './onboarding.ts'
import type { ItemKind } from './recurrence.ts'

/** Never asked (null) counts as having a business: nothing is hidden from older households. */
export function hasBusiness(profile: IncomeProfile | null): boolean {
  return profile !== 'clt'
}

export function isBusinessKind(kind: ItemKind): boolean {
  return kind === 'business_revenue' || kind === 'business_cost'
}

/** Switching to this profile takes the CNPJ parts away, so it asks first. */
export function hidesBusinessOnSwitch(from: IncomeProfile | null, to: IncomeProfile): boolean {
  return hasBusiness(from) && !hasBusiness(to)
}

/**
 * Whether a month leaves the CNPJ out: a salary-only profile, unless money already moved through
 * the Conta PJ that month (that history stays as it was).
 */
export function hidesBusinessMonth(profile: IncomeProfile | null, monthHasBusinessMovement: boolean): boolean {
  return !hasBusiness(profile) && !monthHasBusinessMovement
}

// The household's income profile (households.income_profile, ADR-050) and what it hides
// (ADR-051). Nothing is ever deleted by a switch.

import type { Month } from '../domain/month.ts'
import type { IncomeProfile } from '../domain/onboarding.ts'
import { hasBusiness, hidesBusinessMonth } from '../domain/profile.ts'
import { createAccount, getBusinessAccount } from './accounts.ts'
import { getClient } from './client.ts'

/** Null = never asked (or no household). */
export async function getIncomeProfile(): Promise<IncomeProfile | null> {
  const { data, error } = await getClient()
    .from('households')
    .select('income_profile')
    .order('created_at')
    .limit(1)
    .maybeSingle<{ income_profile: IncomeProfile | null }>()
  if (error) throw new Error(`Failed to load the income profile: ${error.message}`)
  return data?.income_profile ?? null
}

/**
 * "Perfil de renda": saves the profile. One with a CNPJ first gets a Conta PJ at R$ 0,00 when the
 * household has none, so a failure never leaves CNPJ parts without their account.
 */
export async function saveIncomeProfile(householdId: string, profile: IncomeProfile): Promise<{ createdBusinessAccount: boolean }> {
  let createdBusinessAccount = false
  if (hasBusiness(profile) && !(await getBusinessAccount())) {
    await createAccount(householdId, { type: 'business', name: 'Conta PJ', openingBalanceCents: 0 })
    createdBusinessAccount = true
  }
  const { error } = await getClient().from('households').update({ income_profile: profile }).eq('id', householdId)
  if (error) throw new Error(`Failed to save the income profile: ${error.message}`)
  return { createdBusinessAccount }
}

/** Whether the month leaves the CNPJ out of what is shown and computed. */
export async function isBusinessHidden(month: Month): Promise<boolean> {
  const profile = await getIncomeProfile()
  if (hasBusiness(profile)) return false
  const account = await getBusinessAccount()
  if (!account) return true
  const { data, error } = await getClient()
    .from('transactions')
    .select('id, type')
    .eq('account_id', account.id)
    .eq('competence_month', month)
  if (error) throw new Error(`Failed to load the business movements: ${error.message}`)
  // "Conferir saldo" adjustments are not the company's money moving.
  const moved = ((data ?? []) as { type: string }[]).some((row) => row.type !== 'adjustment')
  return hidesBusinessMonth(profile, moved)
}

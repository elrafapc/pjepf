// Onboarding (ADR-050): whether the signed-in user is sent to /boas-vindas, and the one call that
// saves it. finish_onboarding writes everything in one transaction (plan, accounts, income items,
// flags), so a half-saved onboarding can't happen.
import type { IncomeAnswers, OnboardingStatus, PlanAmounts } from '../domain/onboarding.ts'
import type { Month } from '../domain/month.ts'
import { getClient } from './client.ts'

type HouseholdRow = { id: string; onboarding_done: boolean; onboarding_skipped: boolean }
type MemberRow = { user_id: string; display_name: string | null }

/**
 * The user's household and where it stands; null for a user without one (e.g. an admin).
 * The founder is the household's first member: members who joined later never see the onboarding.
 */
export async function getOnboardingStatus(userId: string): Promise<OnboardingStatus | null> {
  const client = getClient()
  const household = await client
    .from('households')
    .select('id, onboarding_done, onboarding_skipped')
    .order('created_at')
    .limit(1)
    .maybeSingle<HouseholdRow>()
  if (household.error) throw new Error(`Failed to load the household: ${household.error.message}`)
  if (!household.data) return null
  const members = await client
    .from('household_members')
    .select('user_id, display_name')
    .eq('household_id', household.data.id)
    .order('created_at')
  if (members.error) throw new Error(`Failed to load the members: ${members.error.message}`)
  const rows = (members.data ?? []) as MemberRow[]
  return {
    householdId: household.data.id,
    done: household.data.onboarding_done === true,
    skipped: household.data.onboarding_skipped === true,
    founder: rows[0]?.user_id === userId,
    displayName: rows.find((row) => row.user_id === userId)?.display_name ?? null,
  }
}

export type FinishOnboardingInput = {
  householdId: string
  displayName: string
  month: Month
  income: IncomeAnswers
  plan: PlanAmounts
}

const args = (householdId: string, displayName: string) => ({
  p_household_id: householdId,
  p_display_name: displayName.trim() || null,
})

/**
 * "Começar": the plan becomes the household's defaults, the Conta corrente (and Conta PJ for a
 * CNPJ) is created when missing, the income becomes recurring items from the month on, and the
 * household is set up.
 */
export async function finishOnboarding(input: FinishOnboardingInput): Promise<void> {
  const { error } = await getClient().rpc('finish_onboarding', {
    ...args(input.householdId, input.displayName),
    p_month: input.month,
    p_profile: input.income.profile,
    p_salary_cents: input.income.salaryCents,
    p_revenue_cents: input.income.revenueCents,
    p_costs_cents: input.income.costsCents,
    p_withdrawal_cents: input.income.withdrawalCents,
    p_plan: input.plan,
  })
  if (error) throw new Error(`Failed to finish the onboarding: ${error.message}`)
}

/**
 * "Fazer depois", or no income given: keeps the zeroed plan and marks the household set up but
 * skipped, so Início offers "Montar meu plano". Saves the name when one was typed.
 */
export async function skipOnboarding(householdId: string, displayName = ''): Promise<void> {
  const { error } = await getClient().rpc('finish_onboarding', {
    ...args(householdId, displayName),
    p_month: null,
    p_profile: null,
    p_salary_cents: null,
    p_revenue_cents: null,
    p_costs_cents: null,
    p_withdrawal_cents: null,
    p_plan: null,
  })
  if (error) throw new Error(`Failed to skip the onboarding: ${error.message}`)
}

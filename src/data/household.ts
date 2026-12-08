import { getClient } from './client.ts'

export type Household = {
  id: string
  name: string
  titheBase: string
  envelopeCents: number
}

type HouseholdRow = {
  id: string
  name: string
  tithe_base: string
  envelope_cents: number
}

/**
 * Returns the signed-in user's household, or null if they belong to none.
 * RLS only exposes households the user is a member of.
 */
export async function getCurrentHousehold(): Promise<Household | null> {
  const { data, error } = await getClient()
    .from('households')
    .select('id, name, tithe_base, envelope_cents')
    .order('created_at')
    .limit(1)
    .maybeSingle<HouseholdRow>()
  if (error) throw new Error(`Failed to load household: ${error.message}`)
  if (!data) return null
  return {
    id: data.id,
    name: data.name,
    titheBase: data.tithe_base,
    envelopeCents: Number(data.envelope_cents),
  }
}

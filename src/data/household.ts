import { getClient } from './client.ts'

export type Household = {
  id: string
  name: string
  /** Default monthly daily-spending envelope (ADR-010, ADR-020). */
  envelopeCents: number
}

type HouseholdRow = {
  id: string
  name: string
  envelope_cents: number
}

const COLUMNS = 'id, name, envelope_cents'

function toHousehold(row: HouseholdRow): Household {
  return { id: row.id, name: row.name, envelopeCents: Number(row.envelope_cents) }
}

/**
 * Returns the signed-in user's household, or null if they belong to none.
 * RLS only exposes households the user is a member of.
 */
export async function getCurrentHousehold(): Promise<Household | null> {
  const { data, error } = await getClient()
    .from('households')
    .select(COLUMNS)
    .order('created_at')
    .limit(1)
    .maybeSingle<HouseholdRow>()
  if (error) throw new Error(`Failed to load household: ${error.message}`)
  return data ? toHousehold(data) : null
}

/** Sets the household's default envelope ("Configurações do lar"). Months with their own envelope keep it. */
export async function updateEnvelope(householdId: string, envelopeCents: number): Promise<Household> {
  if (!Number.isSafeInteger(envelopeCents) || envelopeCents < 0) {
    throw new Error(`Invalid amount: ${envelopeCents} (expected non-negative integer cents)`)
  }
  const { data, error } = await getClient()
    .from('households')
    .update({ envelope_cents: envelopeCents })
    .eq('id', householdId)
    .select(COLUMNS)
    .single<HouseholdRow>()
  if (error) throw new Error(`Failed to update household: ${error.message}`)
  return toHousehold(data)
}

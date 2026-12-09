import { getClient } from './client.ts'

// The daily envelope is the Dia a dia budget group's amount (ADR-030), not a household setting.
export type Household = {
  id: string
  name: string
}

type HouseholdRow = {
  id: string
  name: string
}

const COLUMNS = 'id, name'

function toHousehold(row: HouseholdRow): Household {
  return { id: row.id, name: row.name }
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

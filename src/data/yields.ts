// When each savings box's balance was last checked (P-9): its yields, positive or negative, recorded
// by updateSavingsBalance (transactions.ts).

import { boxesDueForYield, lastYieldDates } from '../domain/yieldReminder.ts'
import { listAccounts, type Account } from './accounts.ts'
import { getClient } from './client.ts'
import { localDate } from './transactions.ts'
import type { TransactionRow } from './types.ts'

/** Newest first, so that a capped answer still holds every box's latest. */
async function listYields(): Promise<{ accountId: string; date: string }[]> {
  const { data, error } = await getClient()
    .from('transactions')
    .select('account_id, date')
    .eq('type', 'yield')
    .order('date', { ascending: false })
  if (error) throw new Error(`Failed to load the yields: ${error.message}`)
  return ((data ?? []) as Pick<TransactionRow, 'account_id' | 'date'>[]).map((row) => ({
    accountId: row.account_id,
    date: row.date,
  }))
}

/** By account id, the date of its last balance update or yield. */
export async function listLastYieldDates(): Promise<Map<string, string>> {
  return lastYieldDates(await listYields())
}

/** The boxes the weekly reminder names, the stalest first. */
export async function listBoxesDueForYield(today: string = localDate()): Promise<Account[]> {
  const [accounts, yields] = await Promise.all([listAccounts(), listYields()])
  return boxesDueForYield(accounts, yields, today)
}

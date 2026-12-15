// What the household already has, for the first steps in "Pendências" and the hints (ADR-051). Read only.

import type { SetupFacts } from '../domain/setup.ts'
import { listAccounts } from './accounts.ts'
import { getClient } from './client.ts'

type Result = { data: unknown; error: { message: string } | null }

/** Whether a query limited to one row found it. */
async function found(query: PromiseLike<Result>): Promise<boolean> {
  const { data, error } = await query
  if (error) throw new Error(`Failed to load the setup status: ${error.message}`)
  return Array.isArray(data) && data.length > 0
}

export async function getSetupFacts(): Promise<SetupFacts> {
  const client = getClient()
  const accounts = await listAccounts()
  const checking = accounts.find((account) => account.type === 'checking')
  const cards = accounts.filter((account) => account.type === 'card')
  // In-use cards first: the statement hint opens the first one.
  const cardIds = [...cards].sort((a, b) => Number(a.inUse === false) - Number(b.inUse === false)).map((card) => card.id)
  // A card out of use asks for nothing (ADR-061).
  const inUseIds = cards.filter((card) => card.inUse !== false).map((card) => card.id)
  const transactions = () => client.from('transactions').select('id')

  const [adjusted, daily, cardEntries, fixedItem, fixedOneOff] = await Promise.all([
    checking ? found(transactions().eq('account_id', checking.id).eq('type', 'adjustment').limit(1)) : false,
    // A checking expense outside the month plan is Dia a dia (ADR-020).
    checking
      ? found(transactions().eq('account_id', checking.id).eq('type', 'expense').is('month_entry_id', null).limit(1))
      : false,
    inUseIds.length > 0 ? found(transactions().in('account_id', inUseIds).limit(1)) : false,
    found(client.from('recurring_items').select('id').eq('kind', 'fixed').limit(1)),
    found(client.from('month_entries').select('id').eq('kind', 'fixed').is('recurring_item_id', null).limit(1)),
  ])

  return {
    checkingBalanceSet: Boolean(checking) && (checking!.openingBalanceCents !== 0 || adjusted),
    cardIds,
    cardsHaveEntries: cardEntries || (cardIds.length > 0 && inUseIds.length === 0),
    hasFixedExpense: fixedItem || fixedOneOff,
    hasSavingsBox: accounts.some((account) => account.type === 'savings'),
    hasDailyExpense: daily,
  }
}

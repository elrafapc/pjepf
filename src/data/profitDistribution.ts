// The month's profit distribution ("saldo final" leaving the business) received into checking
// (ADR-017). Net profit is computed from the plan, so there is no month entry for it: the
// income transaction is linked from month_settings.profit_transaction_id (migration 0003).

import type { Month } from '../domain/month.ts'
import { requireCheckingAccount } from './accounts.ts'
import { getClient } from './client.ts'
import { assertMonth } from './recurring.ts'
import { createPlanIncome, deleteTransaction } from './transactions.ts'
import type { MonthSettingsRow, TransactionRow } from './types.ts'

/** Description of the income transaction, shown as is in the account statement. */
export const PROFIT_DESCRIPTION = 'Distribuição de lucro'

export type ProfitDistribution = {
  transactionId: string
  /** What was received (the net profit when it was marked). */
  amountCents: number
}

async function getSettings(month: Month): Promise<Pick<MonthSettingsRow, 'id' | 'profit_transaction_id'> | null> {
  const { data, error } = await getClient()
    .from('month_settings')
    .select('id, profit_transaction_id')
    .eq('month', month)
    .maybeSingle<Pick<MonthSettingsRow, 'id' | 'profit_transaction_id'>>()
  if (error) throw new Error(`Failed to load month settings: ${error.message}`)
  return data
}

/** The month's received profit distribution, or null when not received. */
export async function getProfitDistribution(month: Month): Promise<ProfitDistribution | null> {
  assertMonth(month)
  const transactionId = (await getSettings(month))?.profit_transaction_id
  if (!transactionId) return null
  const { data, error } = await getClient()
    .from('transactions')
    .select('id, amount_cents')
    .eq('id', transactionId)
    .maybeSingle<Pick<TransactionRow, 'id' | 'amount_cents'>>()
  if (error) throw new Error(`Failed to load profit distribution: ${error.message}`)
  return data ? { transactionId: data.id, amountCents: Number(data.amount_cents) } : null
}

/** Marks the month's net profit received: income in checking, linked from month_settings. */
export async function receiveProfit(householdId: string, month: Month, amountCents: number): Promise<ProfitDistribution> {
  assertMonth(month)
  const existing = await getProfitDistribution(month)
  if (existing) return existing
  const account = await requireCheckingAccount()
  const transaction = await createPlanIncome({ account, amountCents, month, description: PROFIT_DESCRIPTION })
  const { error } = await getClient()
    .from('month_settings')
    .upsert(
      { household_id: householdId, month, profit_transaction_id: transaction.id },
      { onConflict: 'household_id,month' },
    )
  if (error) {
    await deleteTransaction(transaction.id).catch(() => undefined)
    throw new Error(`Failed to save profit distribution: ${error.message}`)
  }
  return { transactionId: transaction.id, amountCents: transaction.amountCents }
}

/** Undoes receiveProfit: deletes the income (the database clears the link). */
export async function undoProfit(month: Month): Promise<void> {
  assertMonth(month)
  const settings = await getSettings(month)
  if (!settings?.profit_transaction_id) return
  await deleteTransaction(settings.profit_transaction_id)
  const { error } = await getClient()
    .from('month_settings')
    .update({ profit_transaction_id: null })
    .eq('id', settings.id)
  if (error) throw new Error(`Failed to undo profit distribution: ${error.message}`)
}

// Month close (T15): a month is flagged closed through month_settings.closed_at, and closing may
// also move money from checking into a savings box. Reopening only clears the flag; a transfer
// already made stays (undo it from the account statement if it was a mistake).

import { balancesByAccount } from '../domain/balances.ts'
import type { CloseBox } from '../domain/monthClose.ts'
import type { Month } from '../domain/month.ts'
import { listAccounts, type Account } from './accounts.ts'
import { getClient } from './client.ts'
import { assertMonth } from './recurring.ts'
import { deleteTransferGroup, deposit, listMovements, localDate } from './transactions.ts'
import type { MonthSettingsRow } from './types.ts'

export type CloseBoxAccount = CloseBox & { account: Account }

export type MonthCloseState = {
  closed: boolean
  /** Null when the household has no checking account yet. */
  checking: Account | null
  /** Active savings boxes with their balance now, oldest first. */
  boxes: CloseBoxAccount[]
}

/** Whether the month is closed. */
export async function isMonthClosed(month: Month): Promise<boolean> {
  assertMonth(month)
  const { data, error } = await getClient()
    .from('month_settings')
    .select('closed_at')
    .eq('month', month)
    .maybeSingle<Pick<MonthSettingsRow, 'closed_at'>>()
  if (error) throw new Error(`Failed to load the month's status: ${error.message}`)
  return data?.closed_at != null
}

/** What the close sheet needs: the closed flag, the checking account and the savings boxes. */
export async function getMonthClose(month: Month): Promise<MonthCloseState> {
  const [closed, accounts, movements] = await Promise.all([isMonthClosed(month), listAccounts(), listMovements()])
  const savings = accounts.filter((account) => account.type === 'savings')
  const balances = balancesByAccount(savings, movements)
  return {
    closed,
    checking: accounts.find((account) => account.type === 'checking') ?? null,
    boxes: savings.map((account) => ({
      id: account.id,
      name: account.name,
      balanceCents: balances.get(account.id) ?? account.openingBalanceCents,
      goalCents: account.goalCents,
      account,
    })),
  }
}

async function setClosedAt(householdId: string, month: Month, closedAt: string | null): Promise<void> {
  const { error } = await getClient()
    .from('month_settings')
    .upsert({ household_id: householdId, month, closed_at: closedAt }, { onConflict: 'household_id,month' })
  if (error) throw new Error(`Failed to ${closedAt ? 'close' : 'reopen'} the month: ${error.message}`)
}

/** Flags the month as closed. */
export async function closeMonth(householdId: string, month: Month): Promise<void> {
  assertMonth(month)
  await setClosedAt(householdId, month, new Date().toISOString())
}

/** Clears the closed flag. */
export async function reopenMonth(householdId: string, month: Month): Promise<void> {
  assertMonth(month)
  await setClosedAt(householdId, month, null)
}

export type CloseTransfer = {
  checking: Account
  savings: Account
  /** Positive cents. */
  amountCents: number
}

/**
 * "Transferir e fechar": the transfer checking → savings box (competence = the closed month) and
 * the closed flag. If flagging fails the transfer is removed again, so nothing is half done.
 */
export async function closeMonthWithTransfer(householdId: string, month: Month, transfer: CloseTransfer): Promise<void> {
  assertMonth(month)
  const legs = await deposit(transfer.checking, transfer.savings, {
    amountCents: transfer.amountCents,
    date: localDate(),
    month,
  })
  try {
    await closeMonth(householdId, month)
  } catch (error) {
    const group = legs[0]?.transferGroup
    if (group) await deleteTransferGroup(group).catch(() => undefined)
    throw error
  }
}

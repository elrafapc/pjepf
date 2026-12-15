// Profit distributions (ADR-031): money the owner takes out of the business account (Conta PJ)
// into checking. Each one is a transfer business → checking without a month entry, with any
// amount and date; a month may have any number of them, and its competence is the month it was
// registered for (Mês → Entradas). The business account holds no other transfer without a month
// entry, which is what tells a distribution apart (the owner's salary carries its month entry).

import type { Month } from '../domain/month.ts'
import { getBusinessAccount, getCheckingAccount, requireBusinessAccount, requireCheckingAccount, type Account } from './accounts.ts'
import { getClient } from './client.ts'
import { isBusinessHidden } from './profile.ts'
import { assertMonth } from './recurring.ts'
import {
  assertDate,
  assertPositiveCents,
  createBusinessTransfer,
  deleteTransferGroup,
  getBalance,
  localDate,
  TRANSACTION_COLUMNS,
  toTransaction,
  type Transaction,
} from './transactions.ts'
import type { TransactionRow } from './types.ts'

/** Description of both legs, shown as is in the account statements. */
export const PROFIT_DESCRIPTION = 'Distribuição de lucro'

export type Distribution = {
  /** Identifies the distribution (both legs share it). */
  transferGroup: string
  date: string
  /** Positive cents. */
  amountCents: number
  /** Who entered it; absent when unknown. */
  createdBy?: string
}

export type DistributionInput = {
  /** Positive cents. */
  amountCents: number
  /** 'YYYY-MM-DD'; defaults to today. */
  date?: string
}

/** Thrown when a distribution is larger than what the business account holds. */
export class DistributionTooLargeError extends Error {
  constructor(readonly availableCents: number) {
    super(`The distribution is larger than the business balance (${availableCents})`)
    this.name = 'DistributionTooLargeError'
  }
}

export type BusinessMonth = {
  /** Null when the household has no business account yet. */
  account: Account | null
  /** The business account's balance now; null without one. */
  balanceCents: number | null
  /** The month's distributions, oldest first. */
  distributions: Distribution[]
  /** Sum of the month's distributions. */
  distributedCents: number
  /**
   * Everything moved from the business account to checking in the month: the owner's salary paid
   * plus the distributions ("Já distribuído no mês", ADR-040). Display only: the projection and the
   * distribution suggestion use distributedCents.
   */
  toOwnerCents: number
  /** The checking account's balance now; null without one. */
  checkingBalanceCents: number | null
  /** The month leaves the CNPJ out (salary-only profile, ADR-051). */
  hidden?: boolean
}

/** The month's transfers out of the business account, oldest first. */
async function listTransfersOut(business: Account, month: Month): Promise<Transaction[]> {
  const { data, error } = await getClient()
    .from('transactions')
    .select(TRANSACTION_COLUMNS)
    .eq('account_id', business.id)
    .eq('type', 'transfer')
    .eq('competence_month', month)
    .order('date')
    .order('created_at')
  if (error) throw new Error(`Failed to load profit distributions: ${error.message}`)
  return ((data ?? []) as TransactionRow[]).map(toTransaction).filter((leg) => leg.amountCents < 0)
}

const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0)

/** What Mês → Entradas shows about the accounts: both balances now and the month's transfers to the owner. */
export async function getBusinessMonth(month: Month): Promise<BusinessMonth> {
  assertMonth(month)
  const [account, checking, hidden] = await Promise.all([getBusinessAccount(), getCheckingAccount(), isBusinessHidden(month)])
  const checkingBalanceCents = checking ? await getBalance(checking) : null
  if (!account) {
    return {
      account: null,
      balanceCents: null,
      distributions: [],
      distributedCents: 0,
      toOwnerCents: 0,
      checkingBalanceCents,
      ...(hidden && { hidden }),
    }
  }
  const [balanceCents, transfers] = await Promise.all([getBalance(account), listTransfersOut(account, month)])
  // A distribution has no month entry; the owner's salary carries its own.
  const distributions = transfers
    .filter((leg) => leg.monthEntryId === null && leg.transferGroup !== null)
    .map((leg) => ({
      transferGroup: leg.transferGroup!,
      date: leg.date,
      amountCents: -leg.amountCents,
      ...(leg.createdBy && { createdBy: leg.createdBy }),
    }))
  return {
    account,
    balanceCents,
    distributions,
    distributedCents: total(distributions.map((distribution) => distribution.amountCents)),
    toOwnerCents: total(transfers.map((leg) => -leg.amountCents)),
    checkingBalanceCents,
    ...(hidden && { hidden }),
  }
}

/** "Registrar distribuição": a transfer business → checking for the month. Refused above the business balance. */
export async function createDistribution(month: Month, { amountCents, date = localDate() }: DistributionInput): Promise<Distribution> {
  assertMonth(month)
  assertPositiveCents(amountCents)
  assertDate(date)
  const business = await requireBusinessAccount()
  const checking = await requireCheckingAccount()
  const available = await getBalance(business)
  if (amountCents > available) throw new DistributionTooLargeError(available)
  const [out] = await createBusinessTransfer({ business, checking, amountCents, month, description: PROFIT_DESCRIPTION, date })
  return { transferGroup: out.transferGroup!, date: out.date, amountCents }
}

async function getLegs(transferGroup: string): Promise<TransactionRow[]> {
  const { data, error } = await getClient().from('transactions').select(TRANSACTION_COLUMNS).eq('transfer_group', transferGroup)
  if (error) throw new Error(`Failed to load profit distribution: ${error.message}`)
  const legs = (data ?? []) as TransactionRow[]
  if (legs.length !== 2 || legs.some((leg) => leg.type !== 'transfer' || leg.month_entry_id !== null)) {
    throw new Error('Not a profit distribution')
  }
  return legs
}

/** Changes a distribution's amount and date (its month stays). Refused above what the business holds. */
export async function updateDistribution(transferGroup: string, { amountCents, date }: Required<DistributionInput>): Promise<void> {
  assertPositiveCents(amountCents)
  assertDate(date)
  const legs = await getLegs(transferGroup)
  const business = await requireBusinessAccount()
  const out = legs.find((leg) => leg.account_id === business.id)
  const into = legs.find((leg) => leg.account_id !== business.id)
  if (!out || !into) throw new Error('Not a profit distribution')
  // What the business would hold without this distribution.
  const available = (await getBalance(business)) - Number(out.amount_cents)
  if (amountCents > available) throw new DistributionTooLargeError(available)
  for (const [leg, signed] of [
    [out, -amountCents],
    [into, amountCents],
  ] as const) {
    const { error } = await getClient().from('transactions').update({ amount_cents: signed, date }).eq('id', leg.id)
    if (error) throw new Error(`Failed to update profit distribution: ${error.message}`)
  }
}

/** Deletes a distribution (both legs). */
export async function deleteDistribution(transferGroup: string): Promise<void> {
  await getLegs(transferGroup)
  await deleteTransferGroup(transferGroup)
}

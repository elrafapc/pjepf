// Credit cards (ADR-008, ADR-022): which statement a purchase falls in, how installments split,
// and what a statement adds up to. Pure: everything comes from the arguments.
//
// A statement is named by its due month (invoice_month). It closes on the closing day and is due
// on the due day; a purchase made on the closing day or later goes to the next statement. When
// the due day is not after the closing day (closes 28, due 5), the due date is the month after
// closing. Days past the end of a month (31 in February) mean the month's last day.
//
// Card transactions are signed from the card's point of view: purchases, pre-loaded statements
// and "não identificado" adjustments that raise a statement are negative (owed); a statement
// payment is a positive transfer leg. So a statement's total is minus the sum of everything on it
// except the payments.

import { addMonths, compareMonths, monthOf, type Month } from './month.ts'

export type CardDays = { closingDay: number; dueDay: number }

/** Largest installment count accepted ("Outro" in "+ Gasto"). */
export const MAX_INSTALLMENTS = 24

function assertDay(day: number, label: string): void {
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new RangeError(`Invalid ${label} day: ${day}`)
}

function assertDays({ closingDay, dueDay }: CardDays): void {
  assertDay(closingDay, 'closing')
  assertDay(dueDay, 'due')
}

function daysInMonth(month: Month): number {
  const year = Number(month.slice(0, 4))
  const index = Number(month.slice(5, 7))
  return new Date(Date.UTC(year, index, 0)).getUTCDate()
}

/** The day in that month, clamped to its last day: (feb, 31) → 28 or 29. */
function dayIn(month: Month, day: number): number {
  return Math.min(day, daysInMonth(month))
}

function dateIn(month: Month, day: number): string {
  return `${month.slice(0, 8)}${String(dayIn(month, day)).padStart(2, '0')}`
}

/** Months from closing to due: 0 when due after closing in the same month, else 1. */
function dueOffset({ closingDay, dueDay }: CardDays): number {
  return dueDay > closingDay ? 0 : 1
}

/** Due month of the statement a purchase on that date ('YYYY-MM-DD') falls in. */
export function invoiceMonthFor(date: string, card: CardDays): Month {
  assertDays(card)
  const month = monthOf(date)
  const day = Number(date.slice(8, 10))
  const closingMonth = day >= dayIn(month, card.closingDay) ? addMonths(month, 1) : month
  return addMonths(closingMonth, dueOffset(card))
}

export type StatementDates = { closingDate: string; dueDate: string }

/** Closing and due dates ('YYYY-MM-DD') of the statement due in that month. */
export function statementDates(invoiceMonth: Month, card: CardDays): StatementDates {
  assertDays(card)
  const closingMonth = addMonths(invoiceMonth, -dueOffset(card))
  return { closingDate: dateIn(closingMonth, card.closingDay), dueDate: dateIn(invoiceMonth, card.dueDay) }
}

/** The statement still taking purchases on that date: the one a purchase today would go to. */
export function openInvoiceMonth(today: string, card: CardDays): Month {
  return invoiceMonthFor(today, card)
}

function assertCount(count: number): void {
  if (!Number.isInteger(count) || count < 1 || count > MAX_INSTALLMENTS) {
    throw new RangeError(`Invalid installment count: ${count} (expected 1–${MAX_INSTALLMENTS})`)
  }
}

/**
 * Splits a total into N installments of whole cents; leftover cents go to the first one
 * (ADR-008): 10000 in 3 → [3334, 3333, 3333].
 */
export function splitInstallments(totalCents: number, count: number): number[] {
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) throw new RangeError(`Invalid total: ${totalCents}`)
  assertCount(count)
  if (totalCents < count) throw new RangeError(`Total of ${totalCents} cents cannot be split in ${count}`)
  const base = Math.floor(totalCents / count)
  return Array.from({ length: count }, (_, index) => (index === 0 ? totalCents - base * (count - 1) : base))
}

export type Installment = {
  /** 1-based. */
  number: number
  count: number
  invoiceMonth: Month
  /** Positive cents. */
  amountCents: number
}

/** One installment per statement, starting with the statement the purchase date falls in. */
export function purchaseInstallments(date: string, totalCents: number, count: number, card: CardDays): Installment[] {
  const first = invoiceMonthFor(date, card)
  return splitInstallments(totalCents, count).map((amountCents, index) => ({
    number: index + 1,
    count,
    invoiceMonth: addMonths(first, index),
    amountCents,
  }))
}

/** "3x de R$ 33,33" vs "1ª de R$ 33,34 + 2x de R$ 33,33": the parts of a split, for the UI. */
export function installmentPlan(totalCents: number, count: number): { first: number; rest: number; count: number } {
  const [first = 0, rest = first] = splitInstallments(totalCents, count)
  return { first, rest, count }
}

export type PurchasePreview = {
  /** Due month of the statement the first installment falls in. */
  invoiceMonth: Month
  /** 'YYYY-MM-DD' due date of that statement. */
  dueDate: string
  /** Due month of the last installment (= invoiceMonth for a one-time purchase). */
  lastInvoiceMonth: Month
  count: number
  /** Cents of the first installment (carries the leftover) and of each other one. */
  first: number
  rest: number
}

/**
 * What the purchase form shows under the date (ADR-042): the first statement, its due date and,
 * with installments, the value of each and the statement of the last one. Null when the date or
 * the split is not valid yet (still typing).
 */
export function purchasePreview(date: string, totalCents: number, count: number, card: CardDays): PurchasePreview | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  if (!Number.isInteger(count) || count < 1 || count > MAX_INSTALLMENTS) return null
  let invoiceMonth: Month
  try {
    invoiceMonth = invoiceMonthFor(date, card)
  } catch {
    return null
  }
  const plan = totalCents >= count && totalCents > 0 ? installmentPlan(totalCents, count) : { first: 0, rest: 0, count }
  return {
    invoiceMonth,
    dueDate: statementDates(invoiceMonth, card).dueDate,
    lastInvoiceMonth: addMonths(invoiceMonth, count - 1),
    count,
    first: plan.first,
    rest: plan.rest,
  }
}

export type CardTransaction = {
  type: string
  invoiceMonth: Month | null
  /** Signed cents, from the card's point of view. */
  amountCents: number
}

export type StatementStatus = 'empty' | 'open' | 'partial' | 'paid'

export type StatementSummary = {
  invoiceMonth: Month
  /** What the statement charges: purchases, pre-loaded amount and adjustments (positive = owed). */
  totalCents: number
  /** Payments made against it (transfers checking → card). */
  paidCents: number
  /** total − paid, never below zero. */
  remainingCents: number
  status: StatementStatus
  /** Something was recorded on it (charge or payment); false = "Sem registro". */
  recorded: boolean
}

/** A statement payment is the card leg of a transfer; everything else on a statement is a charge. */
export function isStatementPayment(transaction: Pick<CardTransaction, 'type'>): boolean {
  return transaction.type === 'transfer'
}

/** What a card's statement adds up to; transactions of other statements are ignored. */
export function statementSummary(transactions: readonly CardTransaction[], invoiceMonth: Month): StatementSummary {
  let totalCents = 0
  let paidCents = 0
  let recorded = false
  for (const transaction of transactions) {
    if (transaction.invoiceMonth === null || compareMonths(transaction.invoiceMonth, invoiceMonth) !== 0) continue
    recorded = true
    if (isStatementPayment(transaction)) paidCents += transaction.amountCents
    else totalCents -= transaction.amountCents
  }
  const remainingCents = Math.max(totalCents - paidCents, 0)
  let status: StatementStatus
  if (totalCents <= 0 && paidCents === 0) status = 'empty'
  else if (remainingCents === 0) status = 'paid'
  else status = paidCents > 0 ? 'partial' : 'open'
  return { invoiceMonth, totalCents, paidCents, remainingCents, status, recorded }
}

/**
 * "Informar fatura real" (ADR-009): the card adjustment that makes the statement's total match
 * the real one. Negative = the real statement is higher (charges never logged); 0 = nothing to do.
 */
export function statementAdjustment(recordedTotalCents: number, realTotalCents: number): number {
  return recordedTotalCents - realTotalCents
}

/**
 * Statements to list on a card's timeline: the open one, the one before it (usually closed,
 * waiting for payment) and every later one with something on it (committed installments),
 * plus any older statement that still has something to pay. Oldest first.
 */
export function timelineMonths(transactions: readonly CardTransaction[], openMonth: Month): Month[] {
  const months = new Set<Month>([addMonths(openMonth, -1), openMonth])
  for (const transaction of transactions) {
    const month = transaction.invoiceMonth
    if (month === null || months.has(month)) continue
    if (compareMonths(month, openMonth) > 0 || statementSummary(transactions, month).remainingCents > 0) months.add(month)
  }
  return [...months].sort(compareMonths)
}

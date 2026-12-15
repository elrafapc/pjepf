import type { PendingStatement } from '../domain/cardUse.ts'
import { monthLabel } from '../domain/month.ts'

/** Why a card can't be turned off: each statement left to pay, by month (ADR-061). */
export function cardOwedMessage(pending: readonly PendingStatement[], money: (cents: number) => string): string {
  const lines = pending.map(({ month, remainingCents }) => `fatura de ${monthLabel(month)}, falta ${money(remainingCents)}`)
  return `Não dá para tirar de uso, o cartão ainda tem o que pagar: ${lines.join('; ')}.`
}

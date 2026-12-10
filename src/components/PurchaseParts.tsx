// Pieces shared by the card purchase forms ("+ Gasto" with a card and the
// purchase edit sheet): the statement preview under the date (ADR-042) and the card picker.

import type { ReactNode } from 'react'
import type { Card } from '../data/cards.ts'
import { accountColor } from '../domain/accountColor.ts'
import { purchasePreview } from '../domain/installments.ts'
import { monthLabel } from '../domain/month.ts'
import { Chip } from '../ui/Chip.tsx'
import { shortDate } from '../ui/format.ts'
import { useMoneyText } from '../ui/useMoneyText.ts'

const text = {
  statement: (month: string, due: string) => `Entra na fatura de ${month} (vence ${due})`,
  installments: (count: number, amount: string, last: string) => `${count}× de ${amount} · última em ${last}`,
  firstDiffers: (amount: string) => ` (1ª de ${amount})`,
  cards: 'Cartão',
}

type StatementPreviewProps = { card: Card; date: string; totalCents: number; installments: number }

/**
 * "Entra na fatura de jan/2027 (vence 05/01)" and, with installments, "3× de R$ 33,33 · última
 * em mar/2027". Live: follows the date, amount and count as they are typed.
 */
export function StatementPreview({ card, date, totalCents, installments }: StatementPreviewProps) {
  const money = useMoneyText()
  const preview = purchasePreview(date, totalCents, installments, card)
  return (
    <div className="statement-preview" aria-live="polite">
      {preview && (
        <>
          <p className="t-caption">{text.statement(monthLabel(preview.invoiceMonth), shortDate(preview.dueDate))}</p>
          {preview.count > 1 && preview.rest > 0 && (
            <p className="t-caption num">
              {text.installments(preview.count, money(preview.rest), monthLabel(preview.lastInvoiceMonth))}
              {preview.first !== preview.rest && text.firstDiffers(money(preview.first))}
            </p>
          )}
        </>
      )}
    </div>
  )
}

type CardPickerProps = {
  cards: readonly Card[]
  value: string | null
  onChange: (cardId: string) => void
  /** Chips before the cards ("À vista" in "+ Gasto"). */
  before?: ReactNode
  label?: string
}

/** One chip per card, each with a swatch of the card's color; the name is always written. */
export function CardPicker({ cards, value, onChange, before, label = text.cards }: CardPickerProps) {
  return (
    <div role="group" aria-label={label} className="chip-row">
      {before}
      {cards.map((card) => (
        <Chip key={card.id} selected={card.id === value} onClick={() => onChange(card.id)}>
          <span className="card-swatch" data-accent={accountColor(card, 'card')} aria-hidden="true" />
          {card.name}
        </Chip>
      ))}
    </div>
  )
}

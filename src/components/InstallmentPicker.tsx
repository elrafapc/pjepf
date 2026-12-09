// "Parcelas" for a card purchase (SCREENS.md §3): 1x 2x 3x 6x or another count, with the value of
// each installment (leftover cents on the first, ADR-008).

import { useState } from 'react'
import { installmentPlan, MAX_INSTALLMENTS } from '../domain/installments.ts'
import { Chip } from '../ui/Chip.tsx'
import { Field } from '../ui/Field.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'

const PRESETS = [1, 2, 3, 6] as const

const text = {
  label: 'Parcelas',
  other: 'Outro',
  count: 'Número de parcelas',
  countHelp: `De 2 a ${MAX_INSTALLMENTS}.`,
  oneTime: (amount: string) => `À vista · ${amount}`,
  equal: (count: number, amount: string) => `${count}x de ${amount}`,
  unequal: (first: string, rest: number, amount: string) => `1ª de ${first} + ${rest}x de ${amount}`,
}

/** "3x de R$ 33,33", "1ª de R$ 33,34 + 2x de R$ 33,33" or "À vista · R$ 45,90". */
function installmentText(totalCents: number, count: number, money: (cents: number) => string): string {
  if (count <= 1) return text.oneTime(money(totalCents))
  if (totalCents < count) return `${count}x`
  const plan = installmentPlan(totalCents, count)
  return plan.first === plan.rest
    ? text.equal(count, money(plan.rest))
    : text.unequal(money(plan.first), count - 1, money(plan.rest))
}

/** The typed count when it is 2–MAX, else 0. */
function validCount(raw: string): number {
  const count = Number(raw)
  return Number.isInteger(count) && count >= 2 && count <= MAX_INSTALLMENTS ? count : 0
}

type InstallmentPickerProps = {
  /** 0 = "Outro" chosen without a valid count yet. */
  value: number
  onChange: (count: number) => void
  /** Purchase total, for the per-installment value. */
  totalCents: number
}

export function InstallmentPicker({ value, onChange, totalCents }: InstallmentPickerProps) {
  const money = useMoneyText()
  const [custom, setCustom] = useState(!PRESETS.includes(value as (typeof PRESETS)[number]))
  const [raw, setRaw] = useState(custom ? String(value) : '')

  function pickPreset(count: number) {
    setCustom(false)
    onChange(count)
  }

  function typeCount(next: string) {
    const digits = next.replace(/\D/g, '').slice(0, 2)
    setRaw(digits)
    onChange(validCount(digits))
  }

  return (
    <div>
      <p className="field__label" aria-hidden="true">
        {text.label}
      </p>
      <div role="group" aria-label={text.label} className="chip-row">
        {PRESETS.map((count) => (
          <Chip key={count} selected={!custom && value === count} onClick={() => pickPreset(count)}>
            {`${count}x`}
          </Chip>
        ))}
        <Chip
          selected={custom}
          onClick={() => {
            setCustom(true)
            onChange(validCount(raw))
          }}
        >
          {text.other}
        </Chip>
      </div>
      {custom && (
        <Field label={text.count} help={text.countHelp}>
          {(control) => (
            <input
              {...control}
              className="input"
              inputMode="numeric"
              autoComplete="off"
              value={raw}
              onChange={(event) => typeCount(event.target.value)}
            />
          )}
        </Field>
      )}
      <p className="field__help num" aria-live="polite">
        {value >= 1 ? installmentText(totalCents, value, money) : ''}
      </p>
    </div>
  )
}

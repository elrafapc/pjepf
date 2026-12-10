import { useId, type Ref } from 'react'
import { centsFromInput, formatAmount } from './format.ts'

type AmountInputProps = {
  /** Cents, never negative. */
  value: number
  onChange: (cents: number) => void
  label: string
  autoFocus?: boolean
  inputRef?: Ref<HTMLInputElement>
}

/** BRL mask built from digits, cash-register style: typing 1, 2, 3 gives R$ 1,23. Numeric keypad on mobile. */
export function AmountInput({ value, onChange, label, autoFocus, inputRef }: AmountInputProps) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id} className="field__label">
        {label}
      </label>
      <input
        id={id}
        ref={inputRef}
        className="amount-input"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        autoFocus={autoFocus}
        value={formatAmount(Math.abs(value))}
        onChange={(event) => onChange(centsFromInput(event.target.value))}
      />
    </div>
  )
}

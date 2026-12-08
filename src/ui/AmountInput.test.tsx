import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AmountInput } from './AmountInput.tsx'

function Harness({ onChange }: { onChange: (cents: number) => void }) {
  const [value, setValue] = useState(0)
  return (
    <AmountInput
      label="Valor"
      value={value}
      onChange={(cents) => {
        onChange(cents)
        setValue(cents)
      }}
    />
  )
}

describe('AmountInput', () => {
  it('formats cents as BRL with a numeric keypad', () => {
    render(<AmountInput label="Valor" value={123456} onChange={() => {}} />)
    const input = screen.getByLabelText('Valor')
    expect(input).toHaveValue('R$ 1.234,56')
    expect(input).toHaveAttribute('inputmode', 'numeric')
  })

  it('builds the amount from typed digits', () => {
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    const input = screen.getByLabelText('Valor')
    expect(input).toHaveValue('R$ 0,00')
    fireEvent.change(input, { target: { value: 'R$ 0,001' } })
    expect(onChange).toHaveBeenLastCalledWith(1)
    fireEvent.change(input, { target: { value: 'R$ 0,012' } })
    fireEvent.change(input, { target: { value: 'R$ 0,123' } })
    expect(onChange).toHaveBeenLastCalledWith(123)
    expect(input).toHaveValue('R$ 1,23')
  })

  it('backspace drops the last digit', () => {
    const onChange = vi.fn()
    render(<AmountInput label="Valor" value={123} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: 'R$ 1,2' } })
    expect(onChange).toHaveBeenLastCalledWith(12)
  })
})

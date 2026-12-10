import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toast, TOAST_MS } from './Toast.tsx'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('Toast', () => {
  it('announces the message with a check, then calls onDone', () => {
    const onDone = vi.fn()
    render(<Toast message="Lançado: Mercado R$ 10,00" onDone={onDone} />)
    expect(screen.getByRole('status')).toHaveTextContent('✓ Lançado: Mercado R$ 10,00')
    act(() => vi.advanceTimersByTime(TOAST_MS))
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('shows nothing without a message', () => {
    const onDone = vi.fn()
    render(<Toast message={null} onDone={onDone} />)
    expect(screen.getByRole('status')).toHaveTextContent('')
    act(() => vi.advanceTimersByTime(TOAST_MS))
    expect(onDone).not.toHaveBeenCalled()
  })
})

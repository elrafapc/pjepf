import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HideValuesProvider, HideValuesToggle } from './HideValues.tsx'
import { Money } from './Money.tsx'
import { useMoneyText } from './useMoneyText.ts'

function Text({ cents }: { cents: number }) {
  const money = useMoneyText()
  return <p>{`Total ${money(cents)}`}</p>
}

function App() {
  return (
    <HideValuesProvider>
      <HideValuesToggle />
      <Money cents={123456} />
      <Money cents={-8500} tone="alert" />
      <Money cents={500} signed />
      <Text cents={9900} />
    </HideValuesProvider>
  )
}

describe('Money', () => {
  beforeEach(() => localStorage.clear())

  it('formats amounts, with a true minus sign and an optional plus', () => {
    render(<App />)
    expect(screen.getByText('R$ 1.234,56')).toBeInTheDocument()
    expect(screen.getByText('−R$ 85,00')).toHaveClass('tone-alert')
    expect(screen.getByText('+R$ 5,00')).toBeInTheDocument()
    expect(screen.getByText('Total R$ 99,00')).toBeInTheDocument()
  })

  it('shows amounts without a provider', () => {
    render(<Money cents={100} />)
    expect(screen.getByText('R$ 1,00')).toBeInTheDocument()
  })

  it('masks every amount while values are hidden, and unmasks them', () => {
    const { container } = render(<App />)
    const toggle = screen.getByRole('button', { name: 'Ocultar valores' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)
    expect(container.textContent).not.toMatch(/\d/)
    expect(screen.getAllByText('R$ •••••')).toHaveLength(3)
    expect(screen.getByText('Total R$ •••••')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar valores' }))
    expect(screen.getByText('R$ 1.234,56')).toBeInTheDocument()
  })

  it('saves the choice on the device and restores it on remount', () => {
    const first = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar valores' }))
    first.unmount()
    render(<App />)
    expect(screen.getByRole('button', { name: 'Mostrar valores' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('R$ 1.234,56')).not.toBeInTheDocument()
  })

  it('still works when localStorage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar valores' }))
    expect(screen.getAllByText('R$ •••••')).toHaveLength(3)
    vi.restoreAllMocks()
  })
})

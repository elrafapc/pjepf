import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessContext } from '../components/useAccess.ts'

vi.mock('../data/access.ts', () => ({ requestRenewal: vi.fn() }))

const { default: Renewal } = await import('./Renewal.tsx')

function show(expiresAt: string | null) {
  return render(
    <MemoryRouter>
      <AccessContext.Provider value={{ householdId: 'h1', expiresAt }}>
        <Renewal />
      </AccessContext.Provider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Renewal', () => {
  it('in the last week, says when it ends and offers the request', () => {
    show('2026-12-14T12:00:00Z')
    expect(screen.getByText('Seu acesso termina em 14/12/2026, daqui a 3 dias.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Solicitar renovação' })).toBeInTheDocument()
  })

  it('earlier, says the request opens in the last week', () => {
    show('2027-02-09T12:00:00Z')
    expect(screen.getByText(/na última semana/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Solicitar renovação' })).not.toBeInTheDocument()
  })

  it('without an expiry, there is nothing to renew', () => {
    show(null)
    expect(screen.getByText('Seu acesso não tem data para terminar.')).toBeInTheDocument()
  })
})

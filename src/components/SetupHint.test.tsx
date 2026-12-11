import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const prefs = vi.hoisted(() => ({ getDismissed: vi.fn(), saveDismissed: vi.fn() }))
vi.mock('../data/preferences.ts', () => prefs)

const { DismissalsProvider } = await import('./DismissalsProvider.tsx')
const { SetupHint } = await import('./SetupHint.tsx')

function Where() {
  const { pathname, search, state } = useLocation()
  return <p data-testid="where">{`${pathname}${search} ${JSON.stringify(state)}`}</p>
}

function renderHint(facts: object | null) {
  return render(
    <MemoryRouter initialEntries={['/mes/2026-12?aba=cartoes']}>
      <DismissalsProvider userId="u1">
        <Routes>
          <Route
            path="*"
            element={
              <>
                <SetupHint block="cards" facts={facts}>
                  <p>Nada por aqui</p>
                </SetupHint>
                <Where />
              </>
            }
          />
        </Routes>
      </DismissalsProvider>
    </MemoryRouter>,
  )
}

const NO_CARDS = { cardIds: [], cardsHaveEntries: false }
const hint = () => screen.queryByRole('link', { name: 'Cadastre o seu' })

beforeEach(() => {
  prefs.getDismissed.mockReset().mockResolvedValue([])
  prefs.saveDismissed.mockReset().mockResolvedValue(undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('SetupHint', () => {
  it('links to the sheet, remembering where the user was', async () => {
    renderHint(NO_CARDS)
    fireEvent.click(await screen.findByRole('link', { name: 'Cadastre o seu' }))
    expect(screen.getByTestId('where')).toHaveTextContent(
      '/contas?abrir=cartao {"origin":{"to":"/mes/2026-12?aba=cartoes","label":"Mês"}}',
    )
  })

  it('can be dismissed for this user, leaving the block as it was', async () => {
    renderHint(NO_CARDS)
    fireEvent.click(await screen.findByRole('button', { name: /^Dispensar dica/ }))
    expect(hint()).not.toBeInTheDocument()
    expect(screen.getByText('Nada por aqui')).toBeInTheDocument()
    expect(prefs.saveDismissed).toHaveBeenCalledWith(['hint:card'])
  })

  it('stays hidden when dismissed before', async () => {
    prefs.getDismissed.mockResolvedValue(['hint:card'])
    renderHint(NO_CARDS)
    await vi.waitFor(() => expect(prefs.getDismissed).toHaveBeenCalled())
    expect(await screen.findByText('Nada por aqui')).toBeInTheDocument()
    expect(hint()).not.toBeInTheDocument()
  })

  it('shows nothing when the dismissals cannot be read', async () => {
    prefs.getDismissed.mockRejectedValue(new Error('offline'))
    renderHint(NO_CARDS)
    expect(await screen.findByText('Nada por aqui')).toBeInTheDocument()
    expect(hint()).not.toBeInTheDocument()
  })

  it('asks again after a failed read, on focus, and then shows the hint', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    prefs.getDismissed.mockRejectedValueOnce(new Error('offline'))
    renderHint(NO_CARDS)
    await vi.waitFor(() => expect(prefs.getDismissed).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(hint()).not.toBeInTheDocument()
    fireEvent.focus(window)
    expect(await screen.findByRole('link', { name: 'Cadastre o seu' })).toBeInTheDocument()
    expect(prefs.getDismissed).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['nothing is missing', { cardIds: ['c1'], cardsHaveEntries: true }],
    ['nothing is known yet', null],
  ])('shows nothing when %s', async (_, facts) => {
    renderHint(facts)
    expect(await screen.findByText('Nada por aqui')).toBeInTheDocument()
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  })
})

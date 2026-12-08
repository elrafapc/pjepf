import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const signOut = vi.fn()
vi.mock('../data/auth.ts', () => ({ signOut: () => signOut() }))

const { default: Dashboard } = await import('./Dashboard.tsx')
const { default: Accounts } = await import('./Accounts.tsx')
const { default: Reports } = await import('./Reports.tsx')
const { default: More } = await import('./More.tsx')

describe('placeholder pages', () => {
  it.each([
    [Dashboard, 'Início'],
    [Accounts, 'Contas'],
    [Reports, 'Relatórios'],
    [More, 'Mais'],
  ])('renders the %# title', (Page, title) => {
    render(<Page />)
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  })

  it('Mais has the Sair button', () => {
    render(<More />)
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))
    expect(signOut).toHaveBeenCalledOnce()
  })
})

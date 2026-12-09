import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const signOut = vi.fn()
vi.mock('../data/auth.ts', () => ({ signOut: () => signOut() }))

const { default: Dashboard } = await import('./Dashboard.tsx')
const { default: Reports } = await import('./Reports.tsx')
const { default: More } = await import('./More.tsx')

describe('placeholder pages', () => {
  it.each([
    [Dashboard, 'Início'],
    [Reports, 'Relatórios'],
    [More, 'Mais'],
  ])('renders the %# title', (Page, title) => {
    render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  })

  it('Mais links to Categorias', () => {
    render(
      <MemoryRouter>
        <More />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Categorias' })).toHaveAttribute('href', '/mais/categorias')
  })

  it('Mais has the Sair button', () => {
    render(
      <MemoryRouter>
        <More />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))
    expect(signOut).toHaveBeenCalledOnce()
  })
})

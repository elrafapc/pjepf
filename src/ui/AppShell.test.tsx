import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from './AppShell.tsx'
import { BottomSheet } from './BottomSheet.tsx'
import { Money } from './Money.tsx'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell
        expenseSheet={({ open, onClose }) => (
          <BottomSheet open={open} title="Novo gasto" onClose={onClose}>
            <p>Formulário</p>
          </BottomSheet>
        )}
      >
        <h1>Conteúdo</h1>
      </AppShell>
    </MemoryRouter>,
  )
}

/** The nav bar's own links: the breadcrumb repeats the screen names. */
const nav = () => within(screen.getByRole('navigation', { name: 'Principal' }))

describe('AppShell', () => {
  it('wraps content in main with the bottom nav and the "+ Gasto" button', () => {
    renderAt('/')
    expect(screen.getByRole('main')).toHaveTextContent('Conteúdo')
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gasto' })).toBeInTheDocument()
  })

  it('marks the tab of the current route as active', () => {
    renderAt('/mes/2026-03')
    expect(nav().getByRole('link', { name: 'Mês' })).toHaveAttribute('aria-current', 'page')
  })

  it('"+ Gasto" opens the new expense sheet', () => {
    renderAt('/contas')
    fireEvent.click(screen.getByRole('button', { name: 'Gasto' }))
    expect(screen.getByRole('dialog', { name: 'Novo gasto' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('"?abrir=gasto" (first steps) opens it, and closing it does not bring it back', () => {
    renderAt('/?abrir=gasto')
    expect(screen.getByRole('dialog', { name: 'Novo gasto' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each([
    ['phone', 390, '.app-shell__header'],
    ['desktop', 1280, '.top-bar'],
  ])('puts the notifications bell in the %s header', (_, width, header) => {
    viewport(width)
    const { container } = render(
      <MemoryRouter>
        <AppShell expenseSheet={() => null} notifications={<button type="button">Sino</button>}>
          <p>Conteúdo</p>
        </AppShell>
      </MemoryRouter>,
    )
    expect(container.querySelector(header)).toContainElement(screen.getByRole('button', { name: 'Sino' }))
    vi.unstubAllGlobals()
  })

  it('has an eye toggle in the header that masks every amount below it', () => {
    localStorage.clear()
    render(
      <MemoryRouter>
        <AppShell expenseSheet={() => null}>
          <Money cents={4590} />
        </AppShell>
      </MemoryRouter>,
    )
    expect(screen.getByText('R$ 45,90')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar valores' }))
    expect(screen.queryByText('R$ 45,90')).not.toBeInTheDocument()
    expect(screen.getByText('R$ •••••')).toBeInTheDocument()
    localStorage.clear()
  })
})

/** Fake viewport: answers the "(min-width: Npx)" query of the shell. */
function viewport(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: width >= Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity),
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

describe('AppShell layout', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the bottom nav at 1023px', () => {
    viewport(1023)
    const { container } = renderAt('/')
    expect(container.querySelector('.bottom-nav')).toBeInTheDocument()
    expect(container.querySelector('.top-bar')).not.toBeInTheDocument()
  })

  it('switches to the top bar at 1024px, with the logo, nav, eye toggle and "+ Gasto"', () => {
    viewport(1024)
    const { container } = renderAt('/')
    expect(container.querySelector('.bottom-nav')).not.toBeInTheDocument()
    const bar = within(container.querySelector<HTMLElement>('.top-bar')!)
    expect(bar.getByRole('link', { name: 'PJ&PF' })).toHaveAttribute('href', '/')
    expect(bar.getByRole('link', { name: 'Início' })).toHaveAttribute('aria-current', 'page')
    expect(bar.getByRole('button', { name: 'Ocultar valores' })).toBeInTheDocument()
    fireEvent.click(bar.getByRole('button', { name: 'Gasto' }))
    expect(screen.getByRole('dialog', { name: 'Novo gasto' })).toBeInTheDocument()
  })

  it.each([390, 1280])('scrolls to the top on any nav tap, the current tab included (%ipx)', (width) => {
    viewport(width)
    const scrollTo = vi.fn()
    vi.stubGlobal('scrollTo', scrollTo)
    renderAt('/')
    fireEvent.click(nav().getByRole('link', { name: 'Início' }))
    fireEvent.click(nav().getByRole('link', { name: 'Contas' }))
    expect(scrollTo).toHaveBeenCalledTimes(2)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0 })
  })
})

describe('AppShell help', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('has "Ajuda" in the top bar, opening the guide in a new tab', () => {
    viewport(1024)
    renderAt('/')
    const link = screen.getByRole('link', { name: 'Ajuda' })
    expect(link).toHaveAttribute('href', '/ajuda')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it.each([
    [1024, true],
    [1023, false],
  ])('puts "Enviar sugestão" right after "Ajuda" only in the top bar (%ipx)', (width, shown) => {
    viewport(width)
    render(
      <MemoryRouter>
        <AppShell expenseSheet={() => null} feedback={<button type="button">Enviar sugestão</button>}>
          <p>Conteúdo</p>
        </AppShell>
      </MemoryRouter>,
    )
    const button = screen.queryByRole('button', { name: 'Enviar sugestão' })
    if (shown) expect(screen.getByRole('link', { name: 'Ajuda' }).nextElementSibling).toBe(button)
    else expect(button).not.toBeInTheDocument()
  })

  it('has no "Ajuda" in the header below 1024px', () => {
    viewport(1023)
    renderAt('/')
    expect(screen.queryByRole('link', { name: 'Ajuda' })).not.toBeInTheDocument()
  })
})

describe('AppShell quick entry', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([390, 1280])('"+ Gasto" is the only entry: no "Compra no cartão" button (%ipx)', (width) => {
    viewport(width)
    renderAt('/contas')
    expect(screen.getByRole('button', { name: 'Gasto' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Compra no cartão' })).not.toBeInTheDocument()
  })
})

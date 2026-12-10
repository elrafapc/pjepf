import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Help from './Help.tsx'
import { guideHeadings, slugify } from './helpHeadings.ts'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Help />
    </MemoryRouter>,
  )
}

describe('guide headings', () => {
  it('slugs a title without its section number or accents', () => {
    expect(slugify('3.6 Cartões')).toBe('cartoes')
    expect(slugify('1. Guia rápido')).toBe('guia-rapido')
  })

  it('numbers a repeated title and skips code blocks', () => {
    const headings = guideHeadings('# T\n## 1. Contas\n```\n## no\n```\n### 4.3 Contas')
    expect(headings.map((heading) => [heading.level, heading.id])).toEqual([
      [2, 'contas'],
      [3, 'contas-2'],
    ])
  })
})

describe('Help', () => {
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).scrollIntoView
  })

  it('renders the guide with its title and a link back to the app', () => {
    renderAt('/ajuda')
    expect(screen.getByRole('heading', { level: 1, name: 'Guia do PJ&PF' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Voltar ao app' })).toHaveAttribute('href', '/')
    expect(screen.getAllByRole('table').length).toBeGreaterThan(0)
  })

  it('every table of contents link points at a heading on the page', () => {
    const { container } = renderAt('/ajuda')
    const links = within(screen.getByRole('navigation', { name: 'Sumário' })).getAllByRole('link')
    const ids = [...container.querySelectorAll('article h2, article h3')].map((heading) => `#${heading.id}`)
    expect(links.map((link) => link.getAttribute('href'))).toEqual(ids)
  })

  it('scrolls to the heading in the address (/ajuda#cartoes)', () => {
    const scrolled: string[] = []
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this.textContent ?? '')
    })
    renderAt('/ajuda#cartoes')
    expect(scrolled).toEqual(['3.6 Cartões'])
  })
})

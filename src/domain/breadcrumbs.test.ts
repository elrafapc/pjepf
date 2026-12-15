import { describe, expect, it } from 'vitest'
import { originFor, originFrom, trailFor } from './breadcrumbs.ts'

const labels = (pathname: string, search = '', name?: string) =>
  trailFor(pathname, search, name)
    .map((crumb) => crumb.label)
    .join(' › ')

describe('trailFor', () => {
  it.each([
    ['/', '', 'Início'],
    ['/mes', '', 'Início › Mês › Entradas'],
    ['/mes/2026-12', '?aba=saidas', 'Início › Mês › Saídas'],
    ['/mes/2026-12', '?aba=cartoes', 'Início › Mês › Cartões'],
    ['/mes/2026-12', '?aba=plano', 'Início › Mês › Plano'],
    ['/mes/2026-12', '?aba=nada', 'Início › Mês › Entradas'],
    ['/contas', '', 'Início › Contas'],
    ['/contas/cartoes/c1', '', 'Início › Contas › Cartão'],
    ['/relatorios', '', 'Início › Relatórios'],
    ['/mais', '', 'Início › Mais'],
    ['/mais/dividas', '', 'Início › Mais › Dívidas'],
    ['/mais/dividas/d1', '', 'Início › Mais › Dívidas › Dívida'],
    ['/mais/categorias', '', 'Início › Mais › Categorias'],
    ['/mais/planejamento', '', 'Início › Mais › Planejamento padrão'],
    ['/mais/perfil', '', 'Início › Mais › Perfil de renda'],
    ['/mais/membros', '', 'Início › Mais › Membros'],
    ['/renovacao', '', 'Início › Renovar acesso'],
    ['/admin', '', 'Início › Mais › Admin'],
    ['/ajuda', '', 'Início › Ajuda'],
    ['/boas-vindas', '', 'Início › Boas-vindas'],
  ])('%s%s → %s', (pathname, search, expected) => {
    expect(labels(pathname, search)).toBe(expected)
  })

  it('names a card or a debt once known', () => {
    expect(labels('/contas/cartoes/c1', '', 'Cartão Exemplo')).toBe('Início › Contas › Cartão Exemplo')
    expect(labels('/mais/dividas/d1', '', 'Empréstimo')).toBe('Início › Mais › Dívidas › Empréstimo')
  })

  it('links every part, keeping the month', () => {
    expect(trailFor('/mes/2026-12', '?aba=plano').map((crumb) => crumb.to)).toEqual([
      '/',
      '/mes/2026-12?aba=entradas',
      '/mes/2026-12?aba=plano',
    ])
  })
})

describe('back to the origin', () => {
  it('remembers the screen by its section name', () => {
    expect(originFor('/', '?mes=2026-12')).toEqual({ to: '/?mes=2026-12', label: 'Início' })
    expect(originFor('/mes/2026-12', '?aba=cartoes')).toEqual({ to: '/mes/2026-12?aba=cartoes', label: 'Mês' })
    expect(originFor('/contas')).toEqual({ to: '/contas', label: 'Contas' })
  })

  it('shows it only on another screen', () => {
    const state = { origin: { to: '/mes/2026-12?aba=cartoes', label: 'Mês' } }
    expect(originFrom(state, '/contas')).toEqual(state.origin)
    expect(originFrom(state, '/mes/2026-12')).toBeNull()
  })

  it('ignores a missing or outside origin', () => {
    expect(originFrom(null, '/contas')).toBeNull()
    expect(originFrom({ origin: { to: '//example.com', label: 'x' } }, '/contas')).toBeNull()
    expect(originFrom({ origin: { to: 'https://example.com', label: 'x' } }, '/contas')).toBeNull()
  })
})

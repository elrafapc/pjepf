// The breadcrumb of each route (T16g) and the "← Voltar para <origem>" a hint or a first step
// leaves behind. Pure.

export type Crumb = { label: string; to: string }

/** Where the user was when a hint or a first step took them elsewhere (router state). */
export type Origin = { to: string; label: string }

const HOME: Crumb = { label: 'Início', to: '/' }
const MONTH_TABS: Record<string, string> = { entradas: 'Entradas', saidas: 'Saídas', cartoes: 'Cartões', plano: 'Plano' }

const FIXED: Record<string, Crumb[]> = {
  '/': [],
  '/contas': [{ label: 'Contas', to: '/contas' }],
  '/relatorios': [{ label: 'Relatórios', to: '/relatorios' }],
  '/mais': [{ label: 'Mais', to: '/mais' }],
  '/ajuda': [{ label: 'Ajuda', to: '/ajuda' }],
  '/boas-vindas': [{ label: 'Boas-vindas', to: '/boas-vindas' }],
  '/renovacao': [{ label: 'Renovar acesso', to: '/renovacao' }],
}

const UNDER_MORE: Record<string, string> = {
  '/mais/dividas': 'Dívidas',
  '/mais/categorias': 'Categorias',
  '/mais/planejamento': 'Planejamento padrão',
  '/mais/perfil': 'Perfil de renda',
  '/mais/membros': 'Membros',
  '/admin': 'Admin',
}

/**
 * From Início down to the screen at `pathname`. `name` is the card's or debt's name on its detail
 * screen, once loaded.
 */
export function trailFor(pathname: string, search = '', name?: string): Crumb[] {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname
  const fixed = FIXED[path]
  if (fixed) return [HOME, ...fixed]

  if (path === '/mes' || path.startsWith('/mes/')) {
    const tab = new URLSearchParams(search).get('aba') ?? 'entradas'
    const value = tab in MONTH_TABS ? tab : 'entradas'
    return [
      HOME,
      { label: 'Mês', to: `${path}?aba=entradas` },
      { label: MONTH_TABS[value]!, to: `${path}?aba=${value}` },
    ]
  }

  const more = { label: 'Mais', to: '/mais' }
  const section = UNDER_MORE[path]
  if (section) return [HOME, more, { label: section, to: path }]
  if (path.startsWith('/contas/cartoes/')) {
    return [HOME, { label: 'Contas', to: '/contas' }, { label: name ?? 'Cartão', to: path }]
  }
  if (path.startsWith('/mais/dividas/')) {
    return [HOME, more, { label: 'Dívidas', to: '/mais/dividas' }, { label: name ?? 'Dívida', to: path }]
  }
  return [HOME]
}

/** The origin to remember when leaving this screen: named after its section ("Início", "Mês"…). */
export function originFor(pathname: string, search = ''): Origin {
  const trail = trailFor(pathname, search)
  return { to: `${pathname}${search}`, label: (trail[1] ?? HOME).label }
}

/** The origin in a router state, only when it is another screen than the one shown. */
export function originFrom(state: unknown, pathname: string): Origin | null {
  const origin = (state as { origin?: Partial<Origin> } | null)?.origin
  if (!origin || typeof origin.to !== 'string' || typeof origin.label !== 'string') return null
  // Only paths of this app.
  if (!origin.to.startsWith('/') || origin.to.startsWith('//')) return null
  return origin.to.split('?')[0] === pathname ? null : { to: origin.to, label: origin.label }
}

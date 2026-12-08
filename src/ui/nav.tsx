import type { ReactNode } from 'react'
import { CalendarIcon, ChartIcon, HomeIcon, MenuIcon, WalletIcon } from './icons.tsx'

export type NavTab = 'inicio' | 'mes' | 'contas' | 'relatorios' | 'mais'

export const NAV_ITEMS: { tab: NavTab; to: string; label: string; icon: ReactNode }[] = [
  { tab: 'inicio', to: '/', label: 'Início', icon: <HomeIcon /> },
  { tab: 'mes', to: '/mes', label: 'Mês', icon: <CalendarIcon /> },
  { tab: 'contas', to: '/contas', label: 'Contas', icon: <WalletIcon /> },
  { tab: 'relatorios', to: '/relatorios', label: 'Relatórios', icon: <ChartIcon /> },
  { tab: 'mais', to: '/mais', label: 'Mais', icon: <MenuIcon /> },
]

/** Tab of a pathname: "/" → inicio, "/mes/2026-03" → mes. Unknown paths → undefined. */
export function tabForPath(pathname: string): NavTab | undefined {
  if (pathname === '/') return 'inicio'
  return NAV_ITEMS.find((item) => item.to !== '/' && (pathname === item.to || pathname.startsWith(`${item.to}/`)))?.tab
}

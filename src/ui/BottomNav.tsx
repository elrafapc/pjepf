import { Link } from 'react-router-dom'
import { NAV_ITEMS, type NavTab } from './nav.tsx'
import { scrollToTop } from './scrollToTop.ts'

export function BottomNav({ active }: { active?: NavTab }) {
  return (
    <nav className="bottom-nav" aria-label="Principal">
      {NAV_ITEMS.map((item) => (
        <Link
          key={item.tab}
          to={item.to}
          className="bottom-nav__item"
          aria-current={item.tab === active ? 'page' : undefined}
          onClick={scrollToTop}
        >
          {item.icon}
          {item.label}
        </Link>
      ))}
    </nav>
  )
}

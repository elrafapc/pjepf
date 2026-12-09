import { Link } from 'react-router-dom'
import { NAV_ITEMS, type NavTab } from './nav.tsx'
import { scrollToTop } from './scrollToTop.ts'

/** Nav links of the desktop top bar. */
export function TopNav({ active }: { active?: NavTab }) {
  return (
    <nav className="top-nav" aria-label="Principal">
      {NAV_ITEMS.map((item) => (
        <Link
          key={item.tab}
          to={item.to}
          className="top-nav__item"
          aria-current={item.tab === active ? 'page' : undefined}
          onClick={scrollToTop}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  )
}

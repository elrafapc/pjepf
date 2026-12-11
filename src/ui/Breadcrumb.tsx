import { Link } from 'react-router-dom'
import type { Crumb, Origin } from '../domain/breadcrumbs.ts'
import { scrollToTop } from './scrollToTop.ts'

type BreadcrumbProps = {
  crumbs: Crumb[]
  origin?: Origin | null
  /** Inside a sheet: its name, added after the screen's trail. */
  sheet?: string
  /** Inside a sheet: closes it when a link is followed. */
  onFollow?: () => void
}

const text = {
  label: 'Você está em',
  sheetLabel: 'Caminho desta janela',
  back: (name: string) => `Voltar para ${name}`,
}

/** "Início › Mês › Plano", every part a link, and "← Voltar para <origem>" when there is one. */
export function Breadcrumb({ crumbs, origin, sheet, onFollow }: BreadcrumbProps) {
  const follow = () => {
    onFollow?.()
    scrollToTop()
  }
  return (
    <nav className="breadcrumb" aria-label={sheet === undefined ? text.label : text.sheetLabel}>
      {origin && (
        <Link to={origin.to} className="breadcrumb__back" onClick={follow}>
          <span aria-hidden="true">← </span>
          {text.back(origin.label)}
        </Link>
      )}
      <ol className="breadcrumb__trail">
        {crumbs.map((crumb, index) => (
          <li key={`${index}-${crumb.to}`}>
            <Link
              to={crumb.to}
              className="breadcrumb__link"
              aria-current={sheet === undefined && index === crumbs.length - 1 ? 'page' : undefined}
              onClick={follow}
            >
              {crumb.label}
            </Link>
          </li>
        ))}
        {sheet !== undefined && (
          <li>
            <span className="breadcrumb__link breadcrumb__here" aria-current="page">
              {sheet}
            </span>
          </li>
        )}
      </ol>
    </nav>
  )
}

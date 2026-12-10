import { Link } from 'react-router-dom'
import { BackupCard } from '../components/BackupCard.tsx'
import { signOut } from '../data/auth.ts'
import { Button } from '../ui/Button.tsx'
import { ChevronRightIcon } from '../ui/icons.tsx'
import { useIsDesktop } from '../ui/useIsDesktop.ts'

const text = {
  title: 'Mais',
  sections: 'Opções',
  debts: 'Dívidas',
  categories: 'Categorias',
  budget: 'Planejamento padrão',
  help: 'Ajuda',
  signOut: 'Sair',
}

export default function More() {
  // From 1024px "Ajuda" is in the top bar.
  const desktop = useIsDesktop()
  return (
    <div className="month-screen">
      <h1 className="t-title">{text.title}</h1>
      <nav aria-label={text.sections} className="card">
        <ul className="item-list">
          <li>
            <Link to="/mais/dividas" className="category-row">
              <span className="category-row__name">{text.debts}</span>
              <ChevronRightIcon size={20} />
            </Link>
          </li>
          <li>
            <Link to="/mais/categorias" className="category-row">
              <span className="category-row__name">{text.categories}</span>
              <ChevronRightIcon size={20} />
            </Link>
          </li>
          <li>
            <Link to="/mais/planejamento" className="category-row">
              <span className="category-row__name">{text.budget}</span>
              <ChevronRightIcon size={20} />
            </Link>
          </li>
          {!desktop && (
            <li>
              <Link to="/ajuda" className="category-row">
                <span className="category-row__name">{text.help}</span>
                <ChevronRightIcon size={20} />
              </Link>
            </li>
          )}
        </ul>
      </nav>
      <BackupCard />
      <Button variant="secondary" block onClick={() => void signOut()}>
        {text.signOut}
      </Button>
    </div>
  )
}

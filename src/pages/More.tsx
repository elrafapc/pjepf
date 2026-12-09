import { Link } from 'react-router-dom'
import { signOut } from '../data/auth.ts'
import { Button } from '../ui/Button.tsx'
import { ChevronRightIcon } from '../ui/icons.tsx'

// Dívidas arrives with its task (T16).
const text = {
  title: 'Mais',
  sections: 'Opções',
  categories: 'Categorias',
  budget: 'Planejamento padrão',
  household: 'Configurações do lar',
  signOut: 'Sair',
}

export default function More() {
  return (
    <div className="month-screen">
      <h1 className="t-title">{text.title}</h1>
      <nav aria-label={text.sections} className="card">
        <ul className="item-list">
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
          <li>
            <Link to="/mais/lar" className="category-row">
              <span className="category-row__name">{text.household}</span>
              <ChevronRightIcon size={20} />
            </Link>
          </li>
        </ul>
      </nav>
      <Button variant="secondary" block onClick={() => void signOut()}>
        {text.signOut}
      </Button>
    </div>
  )
}

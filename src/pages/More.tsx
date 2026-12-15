import { Link } from 'react-router-dom'
import { BackupCard } from '../components/BackupCard.tsx'
import { FeedbackButton } from '../components/FeedbackButton.tsx'
import { useIsAdmin } from '../components/useIsAdmin.ts'
import { signOut } from '../data/auth.ts'
import { Button } from '../ui/Button.tsx'
import { ChevronRightIcon } from '../ui/icons.tsx'
import { useIsDesktop } from '../ui/useIsDesktop.ts'

const text = {
  title: 'Mais',
  sections: 'Opções',
  debts: 'Dívidas',
  categories: 'Categorias',
  members: 'Membros',
  budget: 'Planejamento padrão',
  profile: 'Perfil de renda',
  help: 'Ajuda',
  feedback: 'Enviar sugestão',
  admin: 'Admin',
  signOut: 'Sair',
}

export default function More() {
  // From 1024px "Ajuda" is in the top bar.
  const desktop = useIsDesktop()
  // Only admins see the link (ADR-049); the route refuses everyone else anyway.
  const admin = useIsAdmin()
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
          <li>
            <Link to="/mais/perfil" className="category-row">
              <span className="category-row__name">{text.profile}</span>
              <ChevronRightIcon size={20} />
            </Link>
          </li>
          <li>
            <Link to="/mais/membros" className="category-row">
              <span className="category-row__name">{text.members}</span>
              <ChevronRightIcon size={20} />
            </Link>
          </li>
          {admin && (
            <li>
              <Link to="/admin" className="category-row">
                <span className="category-row__name">{text.admin}</span>
                <ChevronRightIcon size={20} />
              </Link>
            </li>
          )}
          {!desktop && (
            <li>
              <Link to="/ajuda" className="category-row">
                <span className="category-row__name">{text.help}</span>
                <ChevronRightIcon size={20} />
              </Link>
            </li>
          )}
          <li>
            <FeedbackButton className="category-row">
              <span className="category-row__name">{text.feedback}</span>
              <ChevronRightIcon size={20} />
            </FeedbackButton>
          </li>
        </ul>
      </nav>
      <BackupCard />
      <Button variant="secondary" block onClick={() => void signOut()}>
        {text.signOut}
      </Button>
    </div>
  )
}

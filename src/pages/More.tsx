import { signOut } from '../data/auth.ts'
import { Button } from '../ui/Button.tsx'

// Dívidas, Categorias, Planejamento padrão and Configurações do lar arrive with their tasks.
const text = {
  title: 'Mais',
  signOut: 'Sair',
}

export default function More() {
  return (
    <>
      <h1 className="t-title">{text.title}</h1>
      <p style={{ marginTop: 'var(--space-6)' }}>
        <Button variant="secondary" block onClick={() => void signOut()}>
          {text.signOut}
        </Button>
      </p>
    </>
  )
}

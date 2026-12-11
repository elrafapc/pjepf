import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { signIn, type SignInError } from '../data/auth.ts'

const text = {
  title: 'PJ&PF',
  tagline: 'Da empresa para o seu bolso.',
  subtitle: 'Entre com seu e-mail e senha',
  email: 'E-mail',
  password: 'Senha',
  submit: 'Entrar',
  submitting: 'Entrando…',
  help: 'Como funciona',
  signUp: 'Criar conta',
  forgot: 'Esqueci minha senha',
  errors: {
    invalid_credentials: 'E-mail ou senha incorretos.',
    email_not_confirmed: 'Confirme seu e-mail antes de entrar. O link está na mensagem que enviamos.',
    unknown: 'Não foi possível entrar. Tente novamente.',
  } satisfies Record<SignInError, string>,
}

const fieldStyle = { display: 'block', width: '100%', minHeight: 44, fontSize: 16, boxSizing: 'border-box' } as const

export default function Login({ notice }: { notice?: string }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<SignInError | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      setError(await signIn(email, password))
    } catch {
      setError('unknown')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main style={{ maxWidth: 360, margin: '0 auto', padding: 16 }}>
      <h1>{text.title}</h1>
      <p>{text.tagline}</p>
      <p>{text.subtitle}</p>
      {notice && <p role="status">{notice}</p>}
      <form onSubmit={handleSubmit}>
        <label style={{ display: 'block', marginBottom: 12 }}>
          {text.email}
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={fieldStyle}
          />
        </label>
        <label style={{ display: 'block', marginBottom: 12 }}>
          {text.password}
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={fieldStyle}
          />
        </label>
        {error && <p role="alert">{text.errors[error]}</p>}
        <button type="submit" disabled={submitting} style={fieldStyle}>
          {submitting ? text.submitting : text.submit}
        </button>
      </form>
      <p className="t-label">
        <Link to="/esqueci-senha" className="back-link">
          {text.forgot}
        </Link>
      </p>
      <p className="t-label">
        <Link to="/cadastro" className="back-link">
          {text.signUp}
        </Link>
        {' · '}
        <Link to="/ajuda" className="back-link">
          {text.help}
        </Link>
      </p>
    </main>
  )
}

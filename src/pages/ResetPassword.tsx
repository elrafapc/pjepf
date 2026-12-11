// /redefinir-senha (ADR-054): the reset email's link lands here. The link signs the user in; the
// page sets the new password and goes to Início, already logged in.
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { startPasswordRecovery, updatePassword, type AuthUser, type NewPasswordError } from '../data/auth.ts'
import { Button } from '../ui/Button.tsx'
import { Field } from '../ui/Field.tsx'
import { MIN_PASSWORD_LENGTH } from './SignUp.tsx'

const text = {
  title: 'Criar nova senha',
  checking: 'Conferindo o link…',
  password: 'Nova senha',
  passwordHelp: `Pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
  confirm: 'Confirmar nova senha',
  submit: 'Salvar e entrar',
  submitting: 'Salvando…',
  tooShort: `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
  mismatch: 'As senhas não são iguais.',
  invalidTitle: 'Link inválido ou expirado',
  invalidBody: 'O link para criar uma nova senha vale por pouco tempo e só uma vez. Peça outro.',
  again: 'Pedir outro link',
  toLogin: 'Voltar ao login',
  errors: {
    weak_password: 'Senha fraca. Use mais caracteres, misturando letras e números.',
    same_password: 'A nova senha precisa ser diferente da atual.',
    expired: 'O link expirou. Peça outro para criar uma nova senha.',
    unknown: 'Não foi possível salvar a senha. Tente novamente.',
  } satisfies Record<NewPasswordError, string>,
}

type FormError = { field: 'password' | 'confirm' | 'form'; message: string }

export default function ResetPassword({ user }: { user: AuthUser | null }) {
  const navigate = useNavigate()
  // What the URL held: still reading it, a link that signed the user in, a bad link, or no link.
  const [link, setLink] = useState<'pending' | 'ok' | 'invalid' | 'none'>('pending')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<FormError | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    let active = true
    const { hash, search } = window.location
    startPasswordRecovery(hash, search).then(
      (result) => {
        if (!active) return
        // The tokens must not stay in the address bar or the history.
        if (result !== 'none') window.history.replaceState(null, '', window.location.pathname)
        setLink(result)
      },
      () => active && setLink('invalid'),
    )
    return () => {
      active = false
    }
  }, [])

  // Without a link in the URL, a signed-in user may still change the password here.
  const state = link === 'pending' ? 'checking' : link === 'ok' || (link === 'none' && user) ? 'ready' : 'invalid'

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (password.length < MIN_PASSWORD_LENGTH) return setError({ field: 'password', message: text.tooShort })
    if (password !== confirm) return setError({ field: 'confirm', message: text.mismatch })
    setSubmitting(true)
    setError(null)
    try {
      const result = await updatePassword(password)
      if (!result) return navigate('/', { replace: true })
      setError({ field: result === 'weak_password' || result === 'same_password' ? 'password' : 'form', message: text.errors[result] })
    } catch {
      setError({ field: 'form', message: text.errors.unknown })
    } finally {
      setSubmitting(false)
    }
  }

  const fieldError = (field: FormError['field']) => (error?.field === field ? error.message : undefined)

  if (state === 'checking') {
    return (
      <main className="auth-page">
        <p className="t-body tone-neutral">{text.checking}</p>
      </main>
    )
  }

  if (state === 'invalid') {
    return (
      <main className="auth-page">
        <h1 className="t-title">{text.invalidTitle}</h1>
        <p className="t-body">{text.invalidBody}</p>
        <p className="t-label">
          <Link to="/esqueci-senha" className="back-link">
            {text.again}
          </Link>
          {' · '}
          <Link to="/login" className="back-link">
            {text.toLogin}
          </Link>
        </p>
      </main>
    )
  }

  return (
    <main className="auth-page">
      <h1 className="t-title">{text.title}</h1>
      <form onSubmit={handleSubmit}>
        <Field label={text.password} help={text.passwordHelp} error={fieldError('password')}>
          {(control) => (
            <input
              {...control}
              className="input"
              type="password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <Field label={text.confirm} error={fieldError('confirm')}>
          {(control) => (
            <input
              {...control}
              className="input"
              type="password"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          )}
        </Field>
        {fieldError('form') && (
          <p className="field__error" role="alert">
            {fieldError('form')}
          </p>
        )}
        <Button type="submit" block disabled={submitting}>
          {submitting ? text.submitting : text.submit}
        </Button>
      </form>
    </main>
  )
}

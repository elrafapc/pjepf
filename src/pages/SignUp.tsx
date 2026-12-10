import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { signUp, type SignUpError } from '../data/auth.ts'
import { Button } from '../ui/Button.tsx'
import { Field } from '../ui/Field.tsx'

/** Shortest password the form accepts; Supabase may ask for more (weak_password). */
export const MIN_PASSWORD_LENGTH = 8

const text = {
  title: 'Criar conta',
  subtitle: 'O cadastro é só com convite. Use o código que você recebeu.',
  email: 'E-mail',
  password: 'Senha',
  passwordHelp: `Pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
  confirm: 'Confirmar senha',
  code: 'Código de convite',
  submit: 'Criar conta',
  submitting: 'Criando conta…',
  successTitle: 'Confira seu e-mail para confirmar a conta',
  successBody: 'Enviamos um link para {email}. Depois de confirmar, entre com seu e-mail e senha.',
  toLogin: 'Ir para o login',
  haveAccount: 'Já tenho conta',
  help: 'Como funciona',
  mismatch: 'As senhas não são iguais.',
  tooShort: `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
  errors: {
    invalid_code: 'Código de convite inválido ou já usado.',
    email_taken: 'Este e-mail já tem uma conta. Entre pelo login.',
    weak_password: 'Senha fraca. Use mais caracteres, misturando letras e números.',
    invalid_email: 'E-mail inválido.',
    rate_limited: 'Muitas tentativas. Espere alguns minutos e tente de novo.',
    unknown: 'Não foi possível criar a conta. Tente novamente.',
  } satisfies Record<SignUpError, string>,
}

type FormError = { field: 'password' | 'confirm' | 'form'; message: string }

export default function SignUp() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<FormError | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (password.length < MIN_PASSWORD_LENGTH) return setError({ field: 'password', message: text.tooShort })
    if (password !== confirm) return setError({ field: 'confirm', message: text.mismatch })
    setSubmitting(true)
    setError(null)
    try {
      const result = await signUp(email, password, code)
      if (result) setError({ field: result === 'weak_password' ? 'password' : 'form', message: text.errors[result] })
      else setSentTo(email.trim())
    } catch {
      setError({ field: 'form', message: text.errors.unknown })
    } finally {
      setSubmitting(false)
    }
  }

  if (sentTo) {
    return (
      <main className="auth-page">
        <h1 className="t-title">{text.successTitle}</h1>
        <p className="t-body" role="status">
          {text.successBody.replace('{email}', sentTo)}
        </p>
        <p className="t-label">
          <Link to="/login" className="back-link">
            {text.toLogin}
          </Link>
        </p>
      </main>
    )
  }

  const fieldError = (field: FormError['field']) => (error?.field === field ? error.message : undefined)

  return (
    <main className="auth-page">
      <h1 className="t-title">{text.title}</h1>
      <p className="t-body">{text.subtitle}</p>
      <form onSubmit={handleSubmit}>
        <Field label={text.email}>
          {(control) => (
            <input
              {...control}
              className="input"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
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
        <Field label={text.code}>
          {(control) => (
            <input
              {...control}
              className="input"
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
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
      <p className="t-label">
        <Link to="/login" className="back-link">
          {text.haveAccount}
        </Link>
        {' · '}
        <Link to="/ajuda" className="back-link">
          {text.help}
        </Link>
      </p>
    </main>
  )
}

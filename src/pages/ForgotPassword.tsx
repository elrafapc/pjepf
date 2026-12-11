// /esqueci-senha (ADR-054): asks Supabase to email a link to /redefinir-senha. The answer is the
// same whether the email has an account or not.
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { requestPasswordReset, type ResetRequestError } from '../data/auth.ts'
import { Button } from '../ui/Button.tsx'
import { Field } from '../ui/Field.tsx'

const text = {
  title: 'Esqueci minha senha',
  intro: 'Informe o e-mail da sua conta. Enviamos um link para você criar uma nova senha.',
  email: 'E-mail',
  submit: 'Enviar link',
  submitting: 'Enviando…',
  sentTitle: 'Confira seu e-mail',
  sentBody: (email: string) =>
    `Se houver uma conta com ${email}, enviamos um link para criar uma nova senha. O link vale por pouco tempo e só uma vez.`,
  back: 'Voltar ao login',
  errors: {
    rate_limited: 'Muitas tentativas. Espere alguns minutos e tente de novo.',
    unknown: 'Não foi possível enviar o link. Tente novamente.',
  } satisfies Record<ResetRequestError, string>,
}

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<ResetRequestError | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const result = await requestPasswordReset(email)
      if (result) setError(result)
      else setSentTo(email.trim())
    } catch {
      setError('unknown')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page">
      <h1 className="t-title">{sentTo ? text.sentTitle : text.title}</h1>
      {sentTo ? (
        <p className="t-body" role="status">
          {text.sentBody(sentTo)}
        </p>
      ) : (
        <form onSubmit={handleSubmit}>
          <p className="t-body">{text.intro}</p>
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
          {error && (
            <p className="field__error" role="alert">
              {text.errors[error]}
            </p>
          )}
          <Button type="submit" block disabled={submitting}>
            {submitting ? text.submitting : text.submit}
          </Button>
        </form>
      )}
      <p className="t-label">
        <Link to="/login" className="back-link">
          {text.back}
        </Link>
      </p>
    </main>
  )
}

import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { requestAccess, type RequestAccessError } from '../data/admin.ts'
import { signUp, type SignUpError } from '../data/auth.ts'
import { MAX_REQUEST_MESSAGE } from '../domain/invites.ts'
import { Button } from '../ui/Button.tsx'
import { Field } from '../ui/Field.tsx'
import { Tabs } from '../ui/Tabs.tsx'

/** Shortest password the form accepts; Supabase may ask for more (weak_password). */
export const MIN_PASSWORD_LENGTH = 8

const text = {
  title: 'Criar conta',
  modes: 'Como você quer entrar',
  withCode: 'Tenho um código de convite',
  request: 'Solicitar acesso',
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
    signups_closed: 'Cadastros estão fechados no momento.',
    email_rate_limited: 'Muitos cadastros agora. Tente de novo em alguns minutos.',
    rate_limited: 'Muitas tentativas. Espere alguns minutos e tente de novo.',
    unknown: 'Não foi possível criar a conta. Tente novamente.',
  } satisfies Record<SignUpError, string>,
  requestIntro: 'Ainda não tem um convite? Peça acesso com o código geral que você recebeu.',
  name: 'Nome',
  masterCode: 'Código geral',
  message: 'Mensagem (opcional)',
  messageHelp: (used: number) => `${used} de ${MAX_REQUEST_MESSAGE} caracteres.`,
  send: 'Enviar pedido',
  sending: 'Enviando…',
  sentTitle: 'Pedido enviado',
  sentBody:
    'Se o pedido for aprovado, você recebe um código de convite para criar a conta com o e-mail {email}. Use a opção "Tenho um código de convite".',
  requestErrors: {
    refused: 'Código geral inválido ou pedidos fechados no momento.',
    invalid: 'Confira o nome e o e-mail.',
    limit: 'Há muitos pedidos aguardando resposta. Tente de novo mais tarde.',
    unknown: 'Não foi possível enviar o pedido. Tente novamente.',
  } satisfies Record<RequestAccessError, string>,
}

type Mode = 'code' | 'request'

const MODES = [
  { value: 'code', label: text.withCode },
  { value: 'request', label: text.request },
] as const

type FormError = { field: 'password' | 'confirm' | 'form'; message: string }

function InviteForm({ onSent }: { onSent: (email: string) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<FormError | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (password.length < MIN_PASSWORD_LENGTH) return setError({ field: 'password', message: text.tooShort })
    if (password !== confirm) return setError({ field: 'confirm', message: text.mismatch })
    setSubmitting(true)
    setError(null)
    try {
      const result = await signUp(email, password, code)
      if (result) setError({ field: result === 'weak_password' ? 'password' : 'form', message: text.errors[result] })
      else onSent(email.trim())
    } catch {
      setError({ field: 'form', message: text.errors.unknown })
    } finally {
      setSubmitting(false)
    }
  }

  const fieldError = (field: FormError['field']) => (error?.field === field ? error.message : undefined)

  return (
    <form onSubmit={handleSubmit}>
      <p className="t-body">{text.subtitle}</p>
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
  )
}

function RequestForm({ onSent }: { onSent: (email: string) => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [masterCode, setMasterCode] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const result = await requestAccess({ name, email, masterCode, message })
      if (result) setError(text.requestErrors[result])
      else onSent(email.trim().toLowerCase())
    } catch {
      setError(text.requestErrors.unknown)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <p className="t-body">{text.requestIntro}</p>
      <Field label={text.name}>
        {(control) => (
          <input
            {...control}
            className="input"
            type="text"
            autoComplete="name"
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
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
      <Field label={text.masterCode}>
        {(control) => (
          <input
            {...control}
            className="input"
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required
            value={masterCode}
            onChange={(e) => setMasterCode(e.target.value)}
          />
        )}
      </Field>
      <Field label={text.message} help={text.messageHelp(message.length)}>
        {(control) => (
          <textarea
            {...control}
            className="input textarea"
            rows={3}
            maxLength={MAX_REQUEST_MESSAGE}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        )}
      </Field>
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" block disabled={submitting}>
        {submitting ? text.sending : text.send}
      </Button>
    </form>
  )
}

export default function SignUp() {
  const [mode, setMode] = useState<Mode>('code')
  const [sent, setSent] = useState<{ mode: Mode; email: string } | null>(null)

  if (sent) {
    const signedUp = sent.mode === 'code'
    return (
      <main className="auth-page">
        <h1 className="t-title">{signedUp ? text.successTitle : text.sentTitle}</h1>
        <p className="t-body" role="status">
          {(signedUp ? text.successBody : text.sentBody).replace('{email}', sent.email)}
        </p>
        <p className="t-label">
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
      <Tabs label={text.modes} tabs={MODES} value={mode} onChange={setMode}>
        {mode === 'code' ? (
          <InviteForm onSent={(email) => setSent({ mode: 'code', email })} />
        ) : (
          <RequestForm onSent={(email) => setSent({ mode: 'request', email })} />
        )}
      </Tabs>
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

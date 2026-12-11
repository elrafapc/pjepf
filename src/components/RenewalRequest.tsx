// "Solicitar renovação" (ADR-054): an optional message and one button; once sent, "Pedido enviado".
// Used on the expired screen and on /renovacao.
import { useState, type FormEvent } from 'react'
import { requestRenewal, type RenewalError } from '../data/access.ts'
import { MAX_REQUEST_MESSAGE } from '../domain/invites.ts'
import { Button } from '../ui/Button.tsx'
import { Field } from '../ui/Field.tsx'

const text = {
  message: 'Mensagem (opcional)',
  messageHelp: (used: number) => `${used} de ${MAX_REQUEST_MESSAGE} caracteres.`,
  submit: 'Solicitar renovação',
  sending: 'Enviando…',
  sentTitle: 'Pedido enviado',
  sentBody: 'Quando o pedido for aprovado, seu acesso volta a valer, sem precisar fazer nada.',
  errors: {
    not_needed: 'Seu acesso ainda não está perto do fim. Peça a renovação na última semana.',
    invalid: 'A mensagem passa de 500 caracteres.',
    unknown: 'Não foi possível enviar o pedido. Tente novamente.',
  } satisfies Record<RenewalError, string>,
}

export function RenewalRequest({ variant = 'primary' }: { variant?: 'primary' | 'secondary' }) {
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSending(true)
    setError(null)
    try {
      const result = await requestRenewal(message)
      if (result) setError(text.errors[result])
      else setSent(true)
    } catch {
      setError(text.errors.unknown)
    } finally {
      setSending(false)
    }
  }

  if (sent) {
    return (
      <div role="status" className="renewal-sent">
        <p className="t-heading">✓ {text.sentTitle}</p>
        <p className="t-body">{text.sentBody}</p>
      </div>
    )
  }

  return (
    <form className="item-form" onSubmit={handleSubmit}>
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
      <Button type="submit" variant={variant} block disabled={sending}>
        {sending ? text.sending : text.submit}
      </Button>
    </form>
  )
}

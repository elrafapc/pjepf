// "Enviar sugestão" (T16h, ADR-055): a button that opens the sheet. Used in the top bar, in Mais and
// on the expired screen; each place gives its own look and content.
import { useState, type FormEvent, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { sendFeedback, type SendFeedbackError } from '../data/feedback.ts'
import { MAX_FEEDBACK_MESSAGE, MAX_FEEDBACK_PER_DAY, type FeedbackType } from '../domain/feedback.ts'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { Field } from '../ui/Field.tsx'

const text = {
  title: 'Enviar sugestão',
  type: 'Tipo',
  types: [
    { value: 'suggestion', label: 'Sugestão' },
    { value: 'bug', label: 'Problema' },
  ] satisfies { value: FeedbackType; label: string }[],
  message: 'Mensagem',
  counter: (used: number) => `${used} de ${MAX_FEEDBACK_MESSAGE} caracteres.`,
  context: 'Vamos enviar junto: tela atual, versão do app e navegador',
  submit: 'Enviar',
  sending: 'Enviando…',
  sent: 'Obrigado! Recebemos sua mensagem.',
  close: 'Fechar',
  empty: 'Escreva sua mensagem.',
  errors: {
    limit: `Você já enviou ${MAX_FEEDBACK_PER_DAY} mensagens hoje. Amanhã você pode enviar mais.`,
    invalid: `A mensagem precisa ter de 1 a ${MAX_FEEDBACK_MESSAGE} caracteres.`,
    unknown: 'Não foi possível enviar. Tente novamente.',
  } satisfies Record<SendFeedbackError, string>,
}

export function FeedbackButton({ className, children = text.title }: { className: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      <BottomSheet open={open} title={text.title} onClose={() => setOpen(false)}>
        <FeedbackForm onClose={() => setOpen(false)} />
      </BottomSheet>
    </>
  )
}

/** Mounted only while the sheet is open, so it always starts empty. */
function FeedbackForm({ onClose }: { onClose: () => void }) {
  const { pathname, search } = useLocation()
  const [type, setType] = useState<FeedbackType>('suggestion')
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!message.trim()) return setError(text.empty)
    setSending(true)
    setError(null)
    try {
      const result = await sendFeedback({ type, message, route: `${pathname}${search}` })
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
      <div className="item-form">
        <p role="status" className="t-body tone-ok">
          ✓ {text.sent}
        </p>
        <Button block onClick={onClose}>
          {text.close}
        </Button>
      </div>
    )
  }

  return (
    <form className="item-form" onSubmit={handleSubmit} noValidate>
      <div role="radiogroup" aria-label={text.type} className="segmented">
        {text.types.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={type === option.value}
            className="segmented__option"
            onClick={() => setType(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <Field label={text.message} help={text.counter(message.length)} error={error ?? undefined}>
        {(control) => (
          <textarea
            {...control}
            className="input textarea"
            rows={5}
            maxLength={MAX_FEEDBACK_MESSAGE}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
          />
        )}
      </Field>
      <p className="t-caption tone-neutral">{text.context}</p>
      <Button type="submit" block disabled={sending}>
        {sending ? text.sending : text.submit}
      </Button>
    </form>
  )
}

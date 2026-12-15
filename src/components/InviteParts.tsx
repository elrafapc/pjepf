// What the Admin and Mais › Membros share: a new invite code with its ready message, and the
// "ask once more" button.

import { useCallback, useState } from 'react'
import { Button } from '../ui/Button.tsx'
import { ButtonGroup } from '../ui/ButtonGroup.tsx'
import { Field } from '../ui/Field.tsx'

const text = {
  back: 'Voltar',
  code: 'Código',
  message: 'Mensagem para enviar',
  copyCode: 'Copiar código',
  copyMessage: 'Copiar mensagem',
  copied: 'Copiado ✓',
  copyFailed: 'Não deu para copiar. Selecione o texto e copie.',
}

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = useCallback(async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
    } catch {
      setCopied(`${key}:failed`)
    }
  }, [])
  return { copied, copy }
}

/** The new code, its copy button and the ready pt-BR message for the person. */
export function IssuedInvite({ title, code, message }: { title: string; code: string; message: string }) {
  const { copied, copy } = useCopy()
  const failed = copied?.endsWith(':failed')
  return (
    <div className="issued-invite" role="group" aria-label={title}>
      <p className="t-label">{title}</p>
      <p className="t-caption tone-neutral">{text.code}</p>
      <p className="issued-invite__code num">{code}</p>
      <Button variant="secondary" block onClick={() => void copy('code', code)}>
        {copied === 'code' ? text.copied : text.copyCode}
      </Button>
      <Field label={text.message}>
        {(control) => <textarea {...control} className="input textarea" readOnly rows={4} value={message} />}
      </Field>
      <Button variant="secondary" block onClick={() => void copy('message', message)}>
        {copied === 'message' ? text.copied : text.copyMessage}
      </Button>
      {failed && (
        <p className="field__error" role="alert">
          {text.copyFailed}
        </p>
      )}
    </div>
  )
}

type ConfirmButtonProps = {
  label: string
  /** When the label alone does not say what it acts on, e.g. "Remover Ana". */
  ariaLabel?: string
  confirmLabel: string
  /** What happens when confirmed, shown above the two buttons. */
  message?: string
  onConfirm: () => void
  busy: boolean
}

/** A ghost button that asks once more in place before acting. */
export function ConfirmButton({ label, ariaLabel, confirmLabel, message, onConfirm, busy }: ConfirmButtonProps) {
  const [confirming, setConfirming] = useState(false)
  if (!confirming) {
    return (
      <Button variant="ghost" className="btn--danger" aria-label={ariaLabel} disabled={busy} onClick={() => setConfirming(true)}>
        {label}
      </Button>
    )
  }
  const buttons = (
    <ButtonGroup>
      <Button variant="ghost" className="btn--danger" disabled={busy} onClick={onConfirm}>
        {confirmLabel}
      </Button>
      <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
        {text.back}
      </Button>
    </ButtonGroup>
  )
  if (!message) return buttons
  return (
    <div className="confirm-delete" role="group" aria-label={confirmLabel}>
      <p className="t-body confirm-delete__message">{message}</p>
      {buttons}
    </div>
  )
}

import { useState } from 'react'
import { Button } from './Button.tsx'
import { ButtonGroup } from './ButtonGroup.tsx'

type ConfirmDeleteProps = {
  /** What happens when confirmed, e.g. "O pagamento também sai da conta corrente." */
  message: string
  onConfirm: () => void
  busy?: boolean
}

const text = {
  delete: 'Excluir',
  confirm: 'Confirmar exclusão',
  back: 'Voltar',
}

/** "Excluir" in clay; a first tap asks for confirmation in place, a second one deletes. */
export function ConfirmDelete({ message, onConfirm, busy = false }: ConfirmDeleteProps) {
  const [confirming, setConfirming] = useState(false)

  if (!confirming) {
    return (
      <Button variant="ghost" block className="btn--danger" disabled={busy} onClick={() => setConfirming(true)}>
        {text.delete}
      </Button>
    )
  }

  return (
    <div className="confirm-delete" role="group" aria-label={text.confirm}>
      <p className="t-body confirm-delete__message">{message}</p>
      <ButtonGroup fill>
        <Button variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>
          {text.back}
        </Button>
        <Button variant="secondary" className="btn--danger" disabled={busy} onClick={onConfirm}>
          {text.delete}
        </Button>
      </ButtonGroup>
    </div>
  )
}

import { Link } from 'react-router-dom'
import { CloseIcon } from './icons.tsx'

type HintProps = {
  text: string
  action: string
  to: string
  /** Router state of the link (where "Voltar para …" leads). */
  state?: unknown
  onDismiss: () => void
}

const labels = { dismiss: (what: string) => `Dispensar dica: ${what}` }

/** A short suggestion about something missing, with the way to fix it. It never blocks anything. */
export function Hint({ text, action, to, state, onDismiss }: HintProps) {
  return (
    <aside className="hint" aria-label={text}>
      <p className="hint__text t-body">{text}</p>
      <button
        type="button"
        className="icon-btn hint__dismiss"
        aria-label={labels.dismiss(text)}
        // Dismissing changes nothing in the month, so a closed month lets it through.
        data-closed-exempt
        onClick={onDismiss}
      >
        <CloseIcon size={18} />
      </button>
      <Link to={to} state={state} className="btn btn--secondary hint__action">
        {action}
      </Link>
    </aside>
  )
}

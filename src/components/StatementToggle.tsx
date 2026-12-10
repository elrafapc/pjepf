import { useId, useState, type ReactNode } from 'react'
import { Button } from '../ui/Button.tsx'

const text = {
  show: (count: number) => `Ver extrato (${count})`,
}

type StatementToggleProps = {
  /** Keys the expanded state, remembered until the browser tab is closed. */
  accountId: string
  accountName: string
  count: number
  children: ReactNode
}

/** "Ver extrato (N)" on an account card of Contas: collapsed by default (P-1). */
export function StatementToggle({ accountId, accountName, count, children }: StatementToggleProps) {
  const key = `pjepf.contas.extrato.${accountId}`
  const [open, setOpen] = useState(() => sessionStorage.getItem(key) === 'open')
  const id = useId()

  function toggle() {
    if (open) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, 'open')
    setOpen(!open)
  }

  return (
    <div className="statement-toggle">
      <Button
        variant="ghost"
        block
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${text.show(count)} · ${accountName}`}
        onClick={toggle}
      >
        {text.show(count)}
        <span aria-hidden="true">{open ? ' ▴' : ' ▾'}</span>
      </Button>
      <div id={id} hidden={!open}>
        {open && children}
      </div>
    </div>
  )
}

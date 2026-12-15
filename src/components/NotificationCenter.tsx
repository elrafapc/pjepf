// The bell and its "Pendências" panel (P-7, ADR-053). What is listed comes from notices.ts; each
// item can be snoozed for a week, and some can be hidden for good. Both are saved per user.

import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { originFor } from '../domain/breadcrumbs.ts'
import { Button } from '../ui/Button.tsx'
import { ButtonGroup } from '../ui/ButtonGroup.tsx'
import { NotificationBell } from '../ui/NotificationBell.tsx'
import { useDismissals } from './dismissals.ts'
import { useNotices, type Notice } from './notices.ts'

const text = {
  empty: '✓ Nenhuma pendência.',
  snooze: 'Lembrar em 1 semana',
  never: 'Não mostrar mais',
}

const dismissedId = (notice: Notice) => `notice:${notice.id}`

/** `version` changes after a "+ Gasto", which may complete a step without changing the URL. */
export function NotificationCenter({ version = 0 }: { version?: number }) {
  const dismissals = useDismissals()
  const { key } = useLocation()
  const [open, setOpen] = useState(false)
  // Opening the panel reads again: something may have been done on the screen without leaving it.
  const [opened, setOpened] = useState(0)
  const notices = useNotices(`${key}:${version}:${opened}`, opened)
  // Until the user's dismissals load, nothing counts, so a snoozed item never flashes.
  const visible = dismissals
    ? notices.filter((notice) => !dismissals.has(dismissedId(notice)) && !dismissals.isSnoozed(notice.id, notice.count))
    : []

  return (
    <NotificationBell
      count={visible.length}
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setOpened((value) => value + 1)
      }}
    >
      {visible.length === 0 ? (
        <p className="card__empty">{text.empty}</p>
      ) : (
        <ul className="notices">
          {visible.map((notice) => (
            <li key={notice.id} className="notice" aria-labelledby={`notice-${notice.id}`}>
              <h3 id={`notice-${notice.id}`} className="t-label">
                {notice.title}
              </h3>
              <p className="t-caption tone-neutral">{notice.text}</p>
              <ButtonGroup>
                <Action notice={notice} onDone={() => setOpen(false)} />
                <Button variant="ghost" onClick={() => dismissals?.snooze(notice.id, notice.count)}>
                  {text.snooze}
                </Button>
                {notice.dismissible && (
                  <Button variant="ghost" onClick={() => dismissals?.add(dismissedId(notice))}>
                    {text.never}
                  </Button>
                )}
              </ButtonGroup>
            </li>
          ))}
        </ul>
      )}
    </NotificationBell>
  )
}

function Action({ notice: { action }, onDone }: { notice: Notice; onDone: () => void }) {
  const { pathname, search } = useLocation()
  const className = 'btn btn--secondary'
  if ('to' in action) {
    return (
      <Link to={action.to} state={{ origin: originFor(pathname, search) }} className={className} onClick={onDone}>
        {action.label}
      </Link>
    )
  }
  if ('href' in action) {
    return (
      <a
        href={action.href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        onClick={() => {
          action.onFollow()
          onDone()
        }}
      >
        {action.label}
      </a>
    )
  }
  return (
    <Button
      variant="secondary"
      onClick={() => {
        onDone()
        action.run()
      }}
    >
      {action.label}
    </Button>
  )
}

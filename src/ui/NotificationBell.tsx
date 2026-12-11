import { useEffect, useId, useRef, type ReactNode } from 'react'
import { BottomSheet } from './BottomSheet.tsx'
import { Button } from './Button.tsx'
import { BellIcon } from './icons.tsx'
import { useIsDesktop } from './useIsDesktop.ts'

type NotificationBellProps = {
  /** Open items; no badge at 0. */
  count: number
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The panel's content. */
  children: ReactNode
}

const text = {
  title: 'Pendências',
  label: (count: number) => (count === 0 ? 'Pendências' : `Pendências: ${count === 1 ? '1 item' : `${count} itens`}`),
  close: 'Fechar',
}

/** The bell of both top bars: a popover under it from 1024px, a sheet below. */
export function NotificationBell({ count, open, onOpenChange, children }: NotificationBellProps) {
  const desktop = useIsDesktop()
  const titleId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const popover = desktop && open
  const onOpenChangeRef = useRef(onOpenChange)

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange
  })

  useEffect(() => {
    if (!popover) return
    popoverRef.current?.focus()
    function onPointerDown(event: Event) {
      if (!rootRef.current?.contains(event.target as Node)) onOpenChangeRef.current(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onOpenChangeRef.current(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [popover])

  return (
    <div className="bell" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="icon-button bell__button"
        aria-label={text.label(count)}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
      >
        <BellIcon />
        {count > 0 && (
          <span className="bell__badge num" aria-hidden="true">
            {count}
          </span>
        )}
      </button>
      {popover && (
        <div ref={popoverRef} className="bell__popover" role="dialog" aria-labelledby={titleId} tabIndex={-1}>
          <h2 id={titleId} className="t-heading">
            {text.title}
          </h2>
          {children}
        </div>
      )}
      {!desktop && (
        <BottomSheet
          open={open}
          title={text.title}
          onClose={() => onOpenChange(false)}
          action={
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {text.close}
            </Button>
          }
        >
          {children}
        </BottomSheet>
      )}
    </div>
  )
}

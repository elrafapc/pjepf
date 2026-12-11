import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Breadcrumb } from './Breadcrumb.tsx'
import { useBreadcrumbs } from './breadcrumbContext.ts'

type BottomSheetProps = {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  /** Optional control at the right of the title (e.g. "Cancelar"). */
  action?: ReactNode
  /** Extra class on the dialog, for a sheet with its own layout. */
  className?: string
  /** Short name in the breadcrumb ("Ajustar"); the title by default. */
  crumb?: string
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** From this width the sheet opens as a centered dialog instead of from the bottom. */
export const DIALOG_QUERY = '(min-width: 600px)'

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia(DIALOG_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function isWide(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DIALOG_QUERY).matches
}

/**
 * Modal sheet: from the bottom on a phone, a centered dialog from 600px wide. Focus trapped
 * inside, Esc or backdrop closes, focus returns to the opener.
 */
export function BottomSheet({ open, title, onClose, children, action, className, crumb }: BottomSheetProps) {
  const breadcrumbs = useBreadcrumbs()
  const titleId = useId()
  const centered = useSyncExternalStore(subscribe, isWide, () => false)
  const sheetRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  })

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const sheet = sheetRef.current
    const focusables = () => Array.from(sheet?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
    // The breadcrumb comes first in the sheet, but opening it should not land there.
    ;(focusables().find((item) => !item.closest('.breadcrumb')) ?? sheet)?.focus()

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusables()
      const first = items[0]
      const last = items[items.length - 1]
      if (!first || !last) {
        event.preventDefault()
        sheet?.focus()
      } else if (event.shiftKey && (document.activeElement === first || !sheet?.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !sheet?.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      opener?.focus()
    }
  }, [open])

  if (!open) return null

  return createPortal(
    <div
      className={centered ? 'sheet-backdrop sheet-backdrop--center' : 'sheet-backdrop'}
      data-testid="sheet-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={sheetRef}
        className={['sheet', centered && 'sheet--center', className].filter(Boolean).join(' ')}
        data-layout={centered ? 'dialog' : 'bottom'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        {!centered && <div className="sheet__handle" aria-hidden="true" />}
        {breadcrumbs && (
          <Breadcrumb crumbs={breadcrumbs.crumbs} origin={breadcrumbs.origin} sheet={crumb ?? title} onFollow={onClose} />
        )}
        <div className="sheet__header">
          <h2 id={titleId} className="sheet__title">
            {title}
          </h2>
          {action}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

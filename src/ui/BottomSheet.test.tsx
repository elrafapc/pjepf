import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BottomSheet, DIALOG_QUERY } from './BottomSheet.tsx'

function Harness({ onClose = () => {} }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <BottomSheet
        open={open}
        title="Novo gasto"
        onClose={() => {
          onClose()
          setOpen(false)
        }}
      >
        <button type="button">Primeiro</button>
        <button type="button">Último</button>
      </BottomSheet>
    </>
  )
}

function openSheet(onClose?: () => void) {
  render(<Harness onClose={onClose} />)
  const opener = screen.getByRole('button', { name: 'Abrir' })
  opener.focus()
  fireEvent.click(opener)
  return opener
}

describe('BottomSheet', () => {
  it('renders nothing while closed', () => {
    render(<BottomSheet open={false} title="X" onClose={() => {}}>conteúdo</BottomSheet>)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens as a labelled modal dialog and focuses the first control', () => {
    openSheet()
    const dialog = screen.getByRole('dialog', { name: 'Novo gasto' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByRole('button', { name: 'Primeiro' })).toHaveFocus()
  })

  it('traps focus: Tab from the last wraps to the first, Shift+Tab from the first wraps to the last', () => {
    openSheet()
    const first = screen.getByRole('button', { name: 'Primeiro' })
    const last = screen.getByRole('button', { name: 'Último' })
    last.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(first).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(last).toHaveFocus()
  })

  it('pulls focus back inside if it escaped', () => {
    const opener = openSheet()
    opener.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(screen.getByRole('button', { name: 'Primeiro' })).toHaveFocus()
  })

  it('closes on Esc and returns focus to the opener', () => {
    const onClose = vi.fn()
    const opener = openSheet(onClose)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('closes when the backdrop is tapped, not the sheet', () => {
    const onClose = vi.fn()
    openSheet(onClose)
    fireEvent.click(screen.getByRole('dialog'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('sheet-backdrop'))
    expect(onClose).toHaveBeenCalledOnce()
  })

  describe('layout by width', () => {
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    function stubWidth(width: number) {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === DIALOG_QUERY && width >= 600,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }))
    }

    it('below 600px it stays a bottom sheet with a grab handle', () => {
      stubWidth(390)
      render(<BottomSheet open title="Novo gasto" onClose={() => {}}>conteúdo</BottomSheet>)
      const dialog = screen.getByRole('dialog', { name: 'Novo gasto' })
      expect(dialog).toHaveAttribute('data-layout', 'bottom')
      expect(dialog).not.toHaveClass('sheet--center')
      expect(dialog.querySelector('.sheet__handle')).not.toBeNull()
      expect(screen.getByTestId('sheet-backdrop')).not.toHaveClass('sheet-backdrop--center')
    })

    it('from 600px it opens as a centered dialog, still modal and closing on Esc', () => {
      stubWidth(1024)
      const onClose = vi.fn()
      render(<BottomSheet open title="Novo gasto" onClose={onClose}>conteúdo</BottomSheet>)
      const dialog = screen.getByRole('dialog', { name: 'Novo gasto' })
      expect(dialog).toHaveAttribute('data-layout', 'dialog')
      expect(dialog).toHaveClass('sheet--center')
      expect(dialog).toHaveAttribute('aria-modal', 'true')
      expect(dialog.querySelector('.sheet__handle')).toBeNull()
      expect(screen.getByTestId('sheet-backdrop')).toHaveClass('sheet-backdrop--center')
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(onClose).toHaveBeenCalledOnce()
    })
  })
})

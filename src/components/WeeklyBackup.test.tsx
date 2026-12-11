import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackupState } from '../data/backup.ts'

const NOW = new Date(2026, 11, 9, 10, 0) // Wednesday, ISO week 50
const stale = new Date(2026, 11, 1).toISOString()
const fresh = new Date(2026, 11, 8).toISOString()
const longAgo = new Date(2026, 0, 1).toISOString()

let current: BackupState | null
const api = {
  getBackupState: vi.fn(),
  backupToDrive: vi.fn(),
  downloadBackup: vi.fn(),
  disconnectDrive: vi.fn(),
}

vi.mock('../data/backup.ts', async () => {
  const actual = await vi.importActual<typeof import('../data/backup.ts')>('../data/backup.ts')
  return { ...actual, ...api, isDriveConfigured: () => false, loadGoogleScript: () => Promise.resolve() }
})

const { BackupError } = await import('../data/backup.ts')
const { WeeklyBackupProvider } = await import('./WeeklyBackup.tsx')
const { useWeeklyBackup } = await import('./useWeeklyBackup.ts')

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
}

/** Stands in for the item in "Pendências". */
function Reminder() {
  const { due, openPrompt } = useWeeklyBackup()
  return (
    <>
      <p>{due ? 'Lembrete pendente' : 'Sem lembrete'}</p>
      <button type="button" onClick={openPrompt}>
        Abrir
      </button>
    </>
  )
}

function renderApp() {
  return render(
    <WeeklyBackupProvider now={() => NOW}>
      <Reminder />
    </WeeklyBackupProvider>,
  )
}

async function openPrompt() {
  await screen.findByText('Lembrete pendente')
  fireEvent.click(screen.getByRole('button', { name: 'Abrir' }))
}

const stateWith = (lastBackupAt: string | null, householdCreatedAt = longAgo): BackupState => ({
  householdId: 'h1',
  householdCreatedAt,
  lastBackupAt,
  driveFolderId: null,
  driveConnected: false,
})

beforeEach(() => {
  current = stateWith(stale)
  api.getBackupState.mockImplementation(() => Promise.resolve(current))
  api.backupToDrive.mockResolvedValue({ fileName: 'backup-2026-12-09-1000.json', at: NOW })
  api.downloadBackup.mockResolvedValue({ fileName: 'backup-2026-12-09-1000.json', at: NOW })
})

afterEach(() => {
  vi.clearAllMocks()
  setWidth(1024)
})

describe('weekly backup', () => {
  it('is due at 1024px when the week has no backup, and never opens on its own', async () => {
    setWidth(1024)
    renderApp()
    expect(await screen.findByText('Lembrete pendente')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('is not due at 1023px, and does not even load the state', async () => {
    setWidth(1023)
    renderApp()
    await act(async () => {})
    expect(screen.getByText('Sem lembrete')).toBeInTheDocument()
    expect(api.getBackupState).not.toHaveBeenCalled()
  })

  it.each([
    ['this ISO week already has a backup', stateWith(fresh)],
    ['the household is less than a week old', stateWith(null, new Date(2026, 11, 3).toISOString())],
  ])('is not due when %s', async (_, state) => {
    current = state
    renderApp()
    await act(async () => {})
    expect(api.getBackupState).toHaveBeenCalled()
    expect(screen.getByText('Sem lembrete')).toBeInTheDocument()
  })

  it('opens the full-screen prompt when asked, and "Cancelar" closes it', async () => {
    renderApp()
    await openPrompt()
    expect(screen.getByRole('dialog', { name: 'Backup semanal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fazer backup no Google Drive' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Baixar no aparelho' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Lembrete pendente')).toBeInTheDocument()
  })

  it('shows the loader, then "Backup salvo ✓" with the date, and the reminder is cleared', async () => {
    let finish: (value: unknown) => void = () => {}
    api.backupToDrive.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    renderApp()
    await openPrompt()
    fireEvent.click(screen.getByRole('button', { name: 'Fazer backup no Google Drive' }))
    expect(screen.getByRole('status')).toHaveTextContent('Realizando backup de dados…')
    await act(async () => finish({ fileName: 'b.json', at: NOW }))
    expect(await screen.findByRole('heading', { name: /Backup salvo ✓ 09\/12\/2026/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Sem lembrete')).toBeInTheDocument()
  })

  it('"Baixar no aparelho" counts as the backup', async () => {
    renderApp()
    await openPrompt()
    fireEvent.click(screen.getByRole('button', { name: 'Baixar no aparelho' }))
    expect(await screen.findByRole('heading', { name: /Backup salvo ✓/ })).toBeInTheDocument()
    expect(api.downloadBackup).toHaveBeenCalledOnce()
    expect(api.backupToDrive).not.toHaveBeenCalled()
  })

  it.each([
    ['popup_blocked', /bloqueou a janela/],
    ['consent_denied', /permissão do Google Drive não foi concedida/],
    ['network', /Sem conexão/],
    ['drive', /Google Drive não aceitou/],
    ['timeout', /30 segundos/],
  ] as const)('shows a pt-BR message for %s and offers the download, never the loader', async (code, message) => {
    api.backupToDrive.mockRejectedValue(new BackupError(code))
    renderApp()
    await openPrompt()
    fireEvent.click(screen.getByRole('button', { name: 'Fazer backup no Google Drive' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByText('Realizando backup de dados…')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Baixar no aparelho' }))
    expect(await screen.findByRole('heading', { name: /Backup salvo ✓/ })).toBeInTheDocument()
  })

})

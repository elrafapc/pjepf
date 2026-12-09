import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackupState } from '../data/backup.ts'

const NOW = new Date(2026, 11, 9, 10, 0) // Wednesday, ISO week 50
const stale = new Date(2026, 11, 1).toISOString()
const fresh = new Date(2026, 11, 8).toISOString()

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

// Início's own data is not under test here: it stays loading.
vi.mock('../data/dashboard.ts', () => ({ getDashboard: () => new Promise(() => {}) }))

const { BackupError } = await import('../data/backup.ts')
const { WeeklyBackupProvider } = await import('./WeeklyBackup.tsx')
const { default: Dashboard } = await import('../pages/Dashboard.tsx')

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
}

function renderApp() {
  return render(
    <MemoryRouter>
      <WeeklyBackupProvider now={() => NOW}>
        <Dashboard />
      </WeeklyBackupProvider>
    </MemoryRouter>,
  )
}

const stateWith = (lastBackupAt: string | null): BackupState => ({
  householdId: 'h1',
  lastBackupAt,
  driveFolderId: null,
  driveConnected: false,
})

beforeEach(() => {
  sessionStorage.clear()
  current = stateWith(stale)
  api.getBackupState.mockImplementation(() => Promise.resolve(current))
  api.backupToDrive.mockResolvedValue({ fileName: 'backup-2026-12-09-1000.json', at: NOW })
  api.downloadBackup.mockResolvedValue({ fileName: 'backup-2026-12-09-1000.json', at: NOW })
})

afterEach(() => {
  vi.clearAllMocks()
  setWidth(1024)
})

describe('weekly backup prompt', () => {
  it('shows the full-screen prompt at 1024px when the week has no backup', async () => {
    setWidth(1024)
    renderApp()
    expect(await screen.findByRole('dialog', { name: 'Backup semanal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fazer backup no Google Drive' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Baixar no aparelho' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Agora não' })).toBeInTheDocument()
  })

  it('shows nothing at 1023px, no banner either, and does not even load the state', async () => {
    setWidth(1023)
    renderApp()
    await act(async () => {})
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText(/Backup da semana pendente/)).not.toBeInTheDocument()
    expect(api.getBackupState).not.toHaveBeenCalled()
  })

  it('does not show when this ISO week already has a backup', async () => {
    current = stateWith(fresh)
    renderApp()
    await waitFor(() => expect(api.getBackupState).toHaveBeenCalled())
    await act(async () => {})
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText(/Backup da semana pendente/)).not.toBeInTheDocument()
  })

  it('"Agora não" closes it for the session and leaves the banner on Início', async () => {
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Agora não' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText(/Backup da semana pendente/)).toBeInTheDocument()
    expect(sessionStorage.getItem('pjepf.weeklyBackupDismissed')).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: 'Fazer agora' }))
    expect(await screen.findByRole('dialog', { name: 'Backup semanal' })).toBeInTheDocument()
  })

  it('stays closed on the next open in the same session after "Agora não"', async () => {
    sessionStorage.setItem('pjepf.weeklyBackupDismissed', '1')
    renderApp()
    expect(await screen.findByText(/Backup da semana pendente/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows the loader, then "Backup salvo ✓" with the date, and the banner is gone', async () => {
    let finish: (value: unknown) => void = () => {}
    api.backupToDrive.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Fazer backup no Google Drive' }))
    expect(screen.getByRole('status')).toHaveTextContent('Realizando backup de dados…')
    await act(async () => finish({ fileName: 'b.json', at: NOW }))
    expect(await screen.findByRole('heading', { name: /Backup salvo ✓ 09\/12\/2026/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText(/Backup da semana pendente/)).not.toBeInTheDocument()
  })

  it('"Baixar no aparelho" counts as the backup', async () => {
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Baixar no aparelho' }))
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
    fireEvent.click(await screen.findByRole('button', { name: 'Fazer backup no Google Drive' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByText('Realizando backup de dados…')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Baixar no aparelho' }))
    expect(await screen.findByRole('heading', { name: /Backup salvo ✓/ })).toBeInTheDocument()
  })

  it('shows the banner again when the viewport grows to 1024px after "Agora não"', async () => {
    sessionStorage.setItem('pjepf.weeklyBackupDismissed', '1')
    setWidth(800)
    renderApp()
    await act(async () => {})
    expect(screen.queryByText(/Backup da semana pendente/)).not.toBeInTheDocument()
    await act(async () => {
      setWidth(1100)
      window.dispatchEvent(new Event('resize'))
    })
    expect(await screen.findByText(/Backup da semana pendente/)).toBeInTheDocument()
  })
})

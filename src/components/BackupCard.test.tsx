import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = { getBackupState: vi.fn(), backupToDrive: vi.fn(), downloadBackup: vi.fn(), disconnectDrive: vi.fn() }
vi.mock('../data/backup.ts', async () => {
  const actual = await vi.importActual<typeof import('../data/backup.ts')>('../data/backup.ts')
  return { ...actual, ...api, isDriveConfigured: () => false, loadGoogleScript: () => Promise.resolve() }
})
vi.mock('../data/auth.ts', () => ({ signOut: vi.fn() }))

const { BackupCard } = await import('./BackupCard.tsx')

const at = new Date(2026, 11, 9, 14, 30)

beforeEach(() => {
  vi.clearAllMocks()
  api.getBackupState.mockResolvedValue({ householdId: 'h1', householdCreatedAt: '2026-01-01T00:00:00Z', lastBackupAt: at.toISOString(), driveFolderId: 'f1', driveConnected: false })
  api.backupToDrive.mockResolvedValue({ fileName: 'b.json', at })
  api.downloadBackup.mockResolvedValue({ fileName: 'b.json', at })
  api.disconnectDrive.mockResolvedValue(undefined)
})

describe('BackupCard (Mais)', () => {
  it('shows the last backup date and the three actions', async () => {
    render(<BackupCard />, { wrapper: MemoryRouter })
    expect(await screen.findByText(/Último backup: 09\/12\/2026/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fazer backup no Google Drive' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Baixar no aparelho' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Desconectar Google Drive' })).toBeEnabled()
  })

  it('says so when there is no backup yet and hides "Desconectar" without a connection', async () => {
    api.getBackupState.mockResolvedValue({ householdId: 'h1', householdCreatedAt: '2026-01-01T00:00:00Z', lastBackupAt: null, driveFolderId: null, driveConnected: false })
    render(<BackupCard />, { wrapper: MemoryRouter })
    expect(await screen.findByText('Nenhum backup ainda.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Desconectar Google Drive' })).not.toBeInTheDocument()
  })

  it('runs the Drive backup, then shows it saved', async () => {
    render(<BackupCard />, { wrapper: MemoryRouter })
    await screen.findByText(/Último backup/)
    fireEvent.click(screen.getByRole('button', { name: 'Fazer backup no Google Drive' }))
    expect(await screen.findByText(/Backup salvo ✓/)).toBeInTheDocument()
    expect(api.backupToDrive).toHaveBeenCalledOnce()
  })

  it('downloads on the device', async () => {
    render(<BackupCard />, { wrapper: MemoryRouter })
    await screen.findByText(/Último backup/)
    fireEvent.click(screen.getByRole('button', { name: 'Baixar no aparelho' }))
    expect(await screen.findByText(/Backup salvo ✓/)).toBeInTheDocument()
    expect(api.downloadBackup).toHaveBeenCalledOnce()
  })

  it('disconnects Google Drive', async () => {
    render(<BackupCard />, { wrapper: MemoryRouter })
    await screen.findByText(/Último backup/)
    fireEvent.click(screen.getByRole('button', { name: 'Desconectar Google Drive' }))
    await vi.waitFor(() => expect(api.disconnectDrive).toHaveBeenCalledWith('h1'))
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Desconectar Google Drive' })).not.toBeInTheDocument())
  })
})

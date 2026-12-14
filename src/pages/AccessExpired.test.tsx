import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  requestRenewal: vi.fn(),
  getBackupState: vi.fn(),
  downloadBackup: vi.fn(),
  isAdmin: vi.fn(),
  signOut: vi.fn(),
}))
vi.mock('../data/access.ts', () => ({ requestRenewal: api.requestRenewal }))
vi.mock('../data/admin.ts', () => ({ isAdmin: api.isAdmin }))
vi.mock('../data/auth.ts', () => ({ signOut: api.signOut }))
vi.mock('../data/backup.ts', async (original) => ({
  ...(await original<typeof import('../data/backup.ts')>()),
  getBackupState: api.getBackupState,
  downloadBackup: api.downloadBackup,
  isDriveConfigured: () => false,
}))

const { default: AccessExpired } = await import('./AccessExpired.tsx')

// Fake values only. Noon UTC is the same day in São Paulo.
const show = () => render(<AccessExpired expiresAt="2026-12-05T12:00:00Z" />, { wrapper: MemoryRouter })

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset()
  api.isAdmin.mockResolvedValue(false)
  api.signOut.mockResolvedValue(undefined)
  api.getBackupState.mockResolvedValue({
    householdId: 'h1',
    householdCreatedAt: '2026-10-01T00:00:00Z',
    lastBackupAt: null,
    driveFolderId: null,
    driveConnected: false,
  })
})

describe('AccessExpired', () => {
  it('says when the access ended', () => {
    show()
    expect(screen.getByRole('heading', { name: 'Seu acesso terminou em 05/12' })).toBeInTheDocument()
  })

  it('downloads the data with the existing export', async () => {
    api.downloadBackup.mockResolvedValue({ fileName: 'backup-2026-12-11-1200.json', at: new Date() })
    show()
    const download = screen.getByRole('button', { name: 'Baixar meus dados' })
    await waitFor(() => expect(download).toBeEnabled())
    fireEvent.click(download)
    await waitFor(() => expect(api.downloadBackup).toHaveBeenCalled())
    expect(await screen.findByText('✓ Arquivo salvo: backup-2026-12-11-1200.json')).toBeInTheDocument()
  })

  it('asks for a renewal and confirms it was sent', async () => {
    api.requestRenewal.mockResolvedValue(null)
    show()
    fireEvent.change(screen.getByLabelText('Mensagem (opcional)'), { target: { value: 'Quero continuar' } })
    fireEvent.click(screen.getByRole('button', { name: 'Solicitar renovação' }))
    await waitFor(() => expect(api.requestRenewal).toHaveBeenCalledWith('Quero continuar'))
    expect(await screen.findByText('✓ Pedido enviado')).toBeInTheDocument()
  })

  it('shows a refused renewal', async () => {
    api.requestRenewal.mockResolvedValue('unknown')
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Solicitar renovação' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível enviar o pedido.')
  })

  it('still lets the person send a suggestion (ADR-055)', () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Enviar sugestão' }))
    expect(screen.getByRole('dialog', { name: 'Enviar sugestão' })).toBeInTheDocument()
  })

  it('links an admin to the Admin and lets anyone sign out', async () => {
    api.isAdmin.mockResolvedValue(true)
    show()
    expect(await screen.findByRole('link', { name: 'Abrir o Admin' })).toHaveAttribute('href', '/admin')
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))
    expect(api.signOut).toHaveBeenCalled()
  })
})

import { act, fireEvent, render, screen } from '@testing-library/react'
import { useContext } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const listMembers = vi.hoisted(() => vi.fn())
vi.mock('../data/members.ts', () => ({ listMembers }))

const { AuthorsProvider } = await import('./AuthorsProvider.tsx')
const { AuthorsContext, useAuthorLabel } = await import('./authors.ts')

const members = (name: string) => [
  { userId: 'u1', name: 'Ana', email: 'ana@example.com', joinedAt: '2026-12-01', isMe: true },
  { userId: 'u2', name, email: 'b***@example.com', joinedAt: '2026-12-02', isMe: false },
]

function Probe() {
  const label = useAuthorLabel()
  const authors = useContext(AuthorsContext)
  return <button onClick={() => authors?.reload()}>{label('u2') ?? 'ninguém'}</button>
}

beforeEach(() => {
  listMembers.mockReset()
})

describe('AuthorsProvider', () => {
  it('names the authors once loaded and again after a reload', async () => {
    listMembers.mockResolvedValueOnce(members('Bia')).mockResolvedValueOnce(members('Beatriz'))
    render(<AuthorsProvider userId="u1"><Probe /></AuthorsProvider>)
    expect(screen.getByText('ninguém')).toBeInTheDocument()
    fireEvent.click(await screen.findByText('por Bia'))
    expect(await screen.findByText('por Beatriz')).toBeInTheDocument()
  })

  it('a failed read names nobody', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    listMembers.mockRejectedValue(new Error('offline'))
    render(<AuthorsProvider userId="u1"><Probe /></AuthorsProvider>)
    await act(async () => {})
    expect(screen.getByText('ninguém')).toBeInTheDocument()
    log.mockRestore()
  })
})

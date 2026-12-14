import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
const insert = vi.fn()
const from = vi.fn(() => ({ insert }))
vi.mock('./client.ts', () => ({ getClient: () => ({ from, rpc }) }))
vi.mock('./appVersion.ts', () => ({ runningVersion: () => 'abc1234' }))

const { countNewFeedback, listFeedback, sendFeedback, updateFeedback } = await import('./feedback.ts')

beforeEach(() => {
  rpc.mockReset()
  insert.mockReset()
  insert.mockResolvedValue({ error: null })
})

describe('sendFeedback', () => {
  it('sends the trimmed message with the screen, version, browser and window size, and nothing about the author', async () => {
    expect(await sendFeedback({ type: 'bug', message: '  Não abre \n', route: '/mes?aba=plano' })).toBeNull()
    expect(from).toHaveBeenCalledWith('feedback')
    expect(insert).toHaveBeenCalledWith({
      type: 'bug',
      message: 'Não abre',
      route: '/mes?aba=plano',
      app_version: 'abc1234',
      user_agent: navigator.userAgent,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
    })
  })

  it('cuts a long route to what the database accepts', async () => {
    await sendFeedback({ type: 'bug', message: 'x', route: `/${'a'.repeat(300)}` })
    expect(insert.mock.calls[0]![0].route).toHaveLength(200)
  })

  it('maps the refusals', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    insert.mockResolvedValue({ error: { code: 'P0001', message: 'feedback_limit' } })
    expect(await sendFeedback({ type: 'bug', message: 'x', route: '/' })).toBe('limit')
    insert.mockResolvedValue({ error: { code: '23514', message: 'violates check constraint' } })
    expect(await sendFeedback({ type: 'bug', message: '', route: '/' })).toBe('invalid')
    expect(log).not.toHaveBeenCalled()
    insert.mockResolvedValue({ error: { code: '42501', message: 'denied' } })
    expect(await sendFeedback({ type: 'bug', message: 'x', route: '/' })).toBe('unknown')
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})

describe('admin calls', () => {
  it('lists messages in app shape', async () => {
    rpc.mockResolvedValue({
      data: [
        {
          id: 'f1', type: 'bug', message: 'Oi', status: 'new', admin_note: null, user_email: 'a***@example.com', household_name: null,
          route: '/mais', app_version: 'abc1234', user_agent: 'UA', viewport: '390x844', created_at: '2026-12-14T12:00:00Z',
        },
      ],
      error: null,
    })
    expect(await listFeedback()).toEqual([
      {
        id: 'f1', type: 'bug', message: 'Oi', status: 'new', adminNote: null, userEmail: 'a***@example.com', householdName: null,
        route: '/mais', appVersion: 'abc1234', userAgent: 'UA', viewport: '390x844', createdAt: '2026-12-14T12:00:00Z',
      },
    ])
  })

  it('saves status and note, a blank note as null', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    await updateFeedback('f1', 'resolved', '  ')
    expect(rpc).toHaveBeenCalledWith('update_feedback', { p_id: 'f1', p_status: 'resolved', p_admin_note: null })
  })

  it('counts the new ones, and throws when refused', async () => {
    rpc.mockResolvedValue({ data: 3, error: null })
    expect(await countNewFeedback()).toBe(3)
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'not_admin' } })
    await expect(countNewFeedback()).rejects.toThrow('not_admin')
    await expect(listFeedback()).rejects.toThrow('not_admin')
    await expect(updateFeedback('f1', 'new', '')).rejects.toThrow('not_admin')
  })
})

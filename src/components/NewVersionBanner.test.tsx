import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NewVersionBanner } from './NewVersionBanner.tsx'
import { VERSION_POLL_MS } from './useNewVersion.ts'

const fetchMock = vi.fn()
const deployed = (version: string) => fetchMock.mockImplementation(async () => new Response(JSON.stringify({ version })))

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const focus = () =>
  act(async () => {
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(0)
  })
const banner = () => screen.queryByText('Nova versão disponível ·')

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubEnv('VITE_APP_VERSION', 'abc')
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  deployed('abc')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('NewVersionBanner', () => {
  it('stays hidden while the deployed version is the running one', async () => {
    render(<NewVersionBanner />)
    await wait(VERSION_POLL_MS)
    await focus()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenCalledWith('/version.json', { cache: 'no-store' })
    expect(banner()).not.toBeInTheDocument()
  })

  it('finds a new deploy on the 5-minute check, then stops asking', async () => {
    render(<NewVersionBanner />)
    deployed('def')
    await wait(VERSION_POLL_MS - 1)
    expect(banner()).not.toBeInTheDocument()
    await wait(1)
    expect(banner()).toBeInTheDocument()
    await wait(VERSION_POLL_MS)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('finds a new deploy when the window gets focus', async () => {
    render(<NewVersionBanner />)
    deployed('def')
    await focus()
    expect(banner()).toBeInTheDocument()
  })

  it('never reloads on its own, with a form being filled; only the button does', async () => {
    const reload = vi.fn()
    render(
      <>
        <NewVersionBanner onReload={reload} />
        <form>
          <input aria-label="Nome" />
        </form>
      </>,
    )
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Aluguel' } })
    deployed('def')
    await wait(VERSION_POLL_MS * 3)
    await focus()
    expect(reload).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Nome')).toHaveValue('Aluguel')

    fireEvent.click(screen.getByRole('button', { name: 'Recarregar' }))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['offline', () => Promise.reject(new Error('offline'))],
    ['a missing file', async () => new Response('', { status: 404 })],
    ['a page instead of the file', async () => new Response('<!doctype html>')],
    ['a file without a version', async () => new Response('{}')],
  ])('ignores %s', async (_name, answer) => {
    fetchMock.mockImplementation(answer)
    render(<NewVersionBanner />)
    await focus()
    expect(banner()).not.toBeInTheDocument()
  })

  it('checks nothing in a build without a version (dev)', async () => {
    vi.stubEnv('VITE_APP_VERSION', '')
    render(<NewVersionBanner />)
    await wait(VERSION_POLL_MS)
    await focus()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

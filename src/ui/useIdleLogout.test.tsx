import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDLE_MS, useIdleLogout } from './useIdleLogout.ts'

function Probe({ onIdle, active = true }: { onIdle: () => void; active?: boolean }) {
  useIdleLogout(onIdle, active)
  return null
}

function setVisibility(state: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('useIdleLogout', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    setVisibility('visible')
    vi.useRealTimers()
  })

  it('fires after 15 minutes without activity', () => {
    const onIdle = vi.fn()
    render(<Probe onIdle={onIdle} />)
    act(() => vi.advanceTimersByTime(IDLE_MS - 1))
    expect(onIdle).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(onIdle).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['pointerdown', (d: Document) => fireEvent.pointerDown(d)],
    ['pointermove (mouse movement)', (d: Document) => fireEvent.pointerMove(d)],
    ['keydown', (d: Document) => fireEvent.keyDown(d, { key: 'a' })],
    ['touchstart', (d: Document) => fireEvent.touchStart(d)],
    ['scroll', (d: Document) => fireEvent.scroll(d)],
  ])('%s restarts the countdown', (_name, fire) => {
    const onIdle = vi.fn()
    render(<Probe onIdle={onIdle} />)
    act(() => vi.advanceTimersByTime(IDLE_MS - 1000))
    fire(document)
    act(() => vi.advanceTimersByTime(IDLE_MS - 1000))
    expect(onIdle).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1000))
    expect(onIdle).toHaveBeenCalledTimes(1)
  })

  it('fires when the tab comes back after 15+ minutes hidden', () => {
    const onIdle = vi.fn()
    render(<Probe onIdle={onIdle} />)
    setVisibility('hidden')
    vi.setSystemTime(Date.now() + IDLE_MS)
    setVisibility('visible')
    expect(onIdle).toHaveBeenCalledTimes(1)
  })

  it('does not fire when the tab comes back sooner', () => {
    const onIdle = vi.fn()
    render(<Probe onIdle={onIdle} />)
    setVisibility('hidden')
    vi.setSystemTime(Date.now() + IDLE_MS - 1000)
    setVisibility('visible')
    expect(onIdle).not.toHaveBeenCalled()
  })

  it('does nothing while inactive (signed out)', () => {
    const onIdle = vi.fn()
    render(<Probe onIdle={onIdle} active={false} />)
    act(() => vi.advanceTimersByTime(IDLE_MS * 2))
    expect(onIdle).not.toHaveBeenCalled()
  })
})

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ProgressBar } from './ProgressBar.tsx'
import { progressTone } from './progress.ts'

describe('progressTone', () => {
  it('switches at 80% and 100%', () => {
    expect(progressTone(0)).toBe('ok')
    expect(progressTone(0.8)).toBe('ok')
    expect(progressTone(0.81)).toBe('warn')
    expect(progressTone(1)).toBe('warn')
    expect(progressTone(1.01)).toBe('over')
  })
})

describe('ProgressBar', () => {
  function bar() {
    return screen.getByRole('progressbar')
  }

  it('writes the label and percentage', () => {
    render(<ProgressBar value={50} max={100} label="Fixos · 28%" />)
    expect(screen.getByText('Fixos · 28%')).toBeInTheDocument()
    expect(screen.getByText('50%')).toBeInTheDocument()
    expect(bar()).toHaveAttribute('data-tone', 'ok')
    expect(bar()).toHaveAccessibleName('Fixos · 28%')
  })

  it('turns brass above 80%', () => {
    render(<ProgressBar value={81} max={100} />)
    expect(bar()).toHaveAttribute('data-tone', 'warn')
  })

  it('turns clay above 100% and adds the ▲ sign', () => {
    render(<ProgressBar value={120} max={100} />)
    expect(bar()).toHaveAttribute('data-tone', 'over')
    expect(screen.getByText('▲ 120%')).toBeInTheDocument()
  })

  it('caps the fill width at 100%', () => {
    const { container } = render(<ProgressBar value={300} max={100} />)
    expect(container.querySelector<HTMLElement>('.progress__fill')?.style.width).toBe('100%')
  })

  it('handles a zero max', () => {
    render(<ProgressBar value={0} max={0} />)
    expect(bar()).toHaveAttribute('data-tone', 'ok')
    expect(screen.getByText('0%')).toBeInTheDocument()
  })

  it('as a goal stays pine, never shows 100% early, and marks a reached goal with ✓', () => {
    const { rerender } = render(<ProgressBar value={999} max={1000} goal />)
    expect(bar()).toHaveAttribute('data-tone', 'ok')
    expect(screen.getByText('99%')).toBeInTheDocument()
    rerender(<ProgressBar value={1200} max={1000} goal />)
    expect(bar()).toHaveAttribute('data-tone', 'ok')
    expect(screen.getByText('✓ 120%')).toBeInTheDocument()
  })
})

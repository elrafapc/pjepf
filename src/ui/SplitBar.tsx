import { useId } from 'react'
import { useMoneyText } from './useMoneyText.ts'

export type SplitPart = {
  key: string
  name: string
  cents: number
  /** Chart color (a CSS value, e.g. `var(--chart-2)`). */
  color: string
  /** Hatched, so the part is told apart without its color. */
  hatched?: boolean
}

type SplitBarProps = {
  parts: readonly SplitPart[]
  /** What the bar shows; names and amounts are added to it for screen readers. */
  label: string
}

const HEIGHT = 16

/** One bar split in parts of one whole. The legend with names and values is the screen's. */
export function SplitBar({ parts, label }: SplitBarProps) {
  const id = useId()
  const money = useMoneyText()
  const total = parts.reduce((sum, part) => sum + Math.max(part.cents, 0), 0)
  const description = `${label}: ${parts.map((part) => `${part.name} ${money(part.cents)}`).join(', ')}`
  let offset = 0
  return (
    <svg className="split-bar" role="img" aria-label={description} width="100%" height={HEIGHT}>
      <defs>
        {parts
          .filter((part) => part.hatched)
          .map((part) => (
            <pattern key={part.key} id={`${id}-${part.key}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="var(--surface-raised)" />
              <rect width="3" height="6" fill={part.color} />
            </pattern>
          ))}
      </defs>
      <rect width="100%" height={HEIGHT} rx="4" fill="var(--surface)" />
      {total > 0 &&
        parts.map((part) => {
          const width = (Math.max(part.cents, 0) / total) * 100
          const x = offset
          offset += width
          if (width === 0) return null
          return (
            <rect
              key={part.key}
              x={`${x}%`}
              width={`${width}%`}
              height={HEIGHT}
              fill={part.hatched ? `url(#${id}-${part.key})` : part.color}
              stroke="var(--surface-raised)"
              strokeWidth="1"
            />
          )
        })}
    </svg>
  )
}

import type { ReactNode } from 'react'

type ChipProps = {
  selected: boolean
  onClick: () => void
  children: ReactNode
  'aria-label'?: string
}

export function Chip({ selected, onClick, children, ...rest }: ChipProps) {
  return (
    <button type="button" className="chip" aria-pressed={selected} onClick={onClick} {...rest}>
      {children}
    </button>
  )
}

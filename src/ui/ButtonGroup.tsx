import type { HTMLAttributes } from 'react'

type ButtonGroupProps = HTMLAttributes<HTMLDivElement> & {
  /** The buttons share the width of the line. */
  fill?: boolean
}

/** Action buttons side by side: the same gap and height everywhere, wrapping when they don't fit. */
export function ButtonGroup({ fill = false, className, ...rest }: ButtonGroupProps) {
  const classes = ['button-group', fill && 'button-group--fill', className].filter(Boolean).join(' ')
  return <div className={classes} {...rest} />
}

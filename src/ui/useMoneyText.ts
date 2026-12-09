import { formatAmount } from './format.ts'
import { useHideValues } from './useHideValues.ts'

export const MASK = 'R$ •••••'

/** Amount as text, for strings that embed one (labels, notes). Masked while values are hidden. */
export function useMoneyText(): (cents: number, signed?: boolean) => string {
  const { hidden } = useHideValues()
  return (cents, signed = false) => {
    if (hidden) return MASK
    return signed && cents > 0 ? `+${formatAmount(cents)}` : formatAmount(cents)
  }
}

import { useMoneyText } from './useMoneyText.ts'

export type MoneyTone = 'default' | 'muted' | 'alert'

type MoneyProps = {
  cents: number
  tone?: MoneyTone
  /** Show a "+" before positive amounts (negatives always carry their minus). */
  signed?: boolean
}

/** The only way to render a money value (ADR-028). Never used inside inputs. */
export function Money({ cents, tone = 'default', signed = false }: MoneyProps) {
  const money = useMoneyText()
  const className = tone === 'default' ? 'num' : `num tone-${tone === 'muted' ? 'neutral' : 'alert'}`
  return <span className={className}>{money(cents, signed)}</span>
}

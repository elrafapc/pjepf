// Balance evolution of a debt: a plain inline SVG line over the bank's monthly updates (T16, no
// chart library). Months run left to right at equal spacing by calendar month, so a skipped month
// shows as a longer segment. The amounts are in the list below the chart; the chart gives the shape
// and its text alternative says where it started and ended (through the hide-values formatter).

import { sortedBalances, type DebtBalance } from '../domain/debts.ts'
import { monthLabel, monthsBetween } from '../domain/month.ts'
import { useMoneyText } from '../ui/useMoneyText.ts'

const WIDTH = 320
const HEIGHT = 140
const PAD_X = 12
const PAD_Y = 12

const text = {
  label: (first: string, last: string) => `Evolução do saldo devedor: ${first}, ${last}`,
  point: (month: string, amount: string) => `${month} ${amount}`,
  single: 'Só há uma atualização. O gráfico aparece com a segunda.',
}

export function BalanceChart({ balances }: { balances: readonly DebtBalance[] }) {
  const money = useMoneyText()
  const points = sortedBalances(balances)
  const first = points[0]
  const last = points.at(-1)
  if (!first || !last) return null
  if (points.length < 2) return <p className="card__note tone-neutral">{text.single}</p>

  const span = monthsBetween(first.month, last.month)
  const max = Math.max(...points.map((point) => point.balanceCents))
  const min = Math.min(...points.map((point) => point.balanceCents))
  const range = max - min || 1
  const x = (month: string) => PAD_X + (monthsBetween(first.month, month) / span) * (WIDTH - 2 * PAD_X)
  const y = (cents: number) => PAD_Y + ((max - cents) / range) * (HEIGHT - 2 * PAD_Y)
  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(point.month).toFixed(1)} ${y(point.balanceCents).toFixed(1)}`).join(' ')

  return (
    <figure className="balance-chart">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={text.label(
          text.point(monthLabel(first.month), money(first.balanceCents)),
          text.point(monthLabel(last.month), money(last.balanceCents)),
        )}
        className="balance-chart__svg"
        preserveAspectRatio="xMidYMid meet"
      >
        <path d={path} className="balance-chart__line" fill="none" />
        {points.map((point) => (
          <circle key={point.month} cx={x(point.month)} cy={y(point.balanceCents)} r={3.5} className="balance-chart__dot" />
        ))}
      </svg>
      <figcaption className="balance-chart__axis t-caption">
        <span>{monthLabel(first.month)}</span>
        <span>{monthLabel(last.month)}</span>
      </figcaption>
    </figure>
  )
}

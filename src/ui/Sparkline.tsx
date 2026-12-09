const WIDTH = 440
const HEIGHT = 70
const PAD = 4

/** A line with a soft area under it, no axes. Decorative: the value it ends on is written beside it. */
export function Sparkline({ values }: { values: readonly number[] }) {
  if (values.length === 0) return null
  const series = values.length === 1 ? [values[0]!, values[0]!] : values
  const min = Math.min(...series)
  const range = Math.max(...series) - min
  const points = series
    .map((value, index) => {
      const x = (index / (series.length - 1)) * WIDTH
      const y = range === 0 ? HEIGHT / 2 : PAD + (1 - (value - min) / range) * (HEIGHT - 2 * PAD)
      return `${+x.toFixed(1)},${+y.toFixed(1)}`
    })
    .join(' ')
  return (
    <svg className="sparkline" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
      <polygon className="sparkline__area" points={`${points} ${WIDTH},${HEIGHT} 0,${HEIGHT}`} />
      <polyline className="sparkline__line" points={points} />
    </svg>
  )
}

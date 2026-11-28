import { useId, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { ChartTooltip, type TooltipRow } from './ChartTooltip'
import { useElementWidth } from './useElementWidth'

export type LineSeries = {
  id: string
  label: string
  /** One value per point; `null` leaves a gap (no data that day), never a drop to zero. */
  values: (number | null)[]
  /** A CSS colour, usually a token: `var(--color-ink)`. */
  color: string
  dashed?: boolean
  /** Soft wash under the line (the series colour at ~8 %). Only for the main series. */
  area?: boolean
}

export type LinePoint = {
  key: string
  /** Tick label under the axis, or null for no tick at this point. */
  tick: string | null
  /** Heading of the tooltip and the table row. */
  title: string
}

export type LineChartProps = {
  points: LinePoint[]
  series: LineSeries[]
  /** Accessible summary of the whole chart. */
  label: string
  /** Unit over the y axis („pacientů“) and after tooltip values („pac.“). */
  yUnit: string
  valueUnit?: string
  /** Round axis maximum and ticks, from `niceScale`. */
  scale: { max: number; ticks: number[] }
  /** Point drawn as the current one: a soft brand band, its tick in ink and the main series' value printed. */
  highlight?: number
  height?: number
  format?: (v: number) => string
  /** Extra tooltip rows for a point (a difference, a note). */
  extraRows?: (index: number) => TooltipRow[]
  tooltipFooter?: (index: number) => ReactNode
}

const PAD = { top: 22, right: 12, bottom: 30, left: 40 }

function segments(values: (number | null)[]) {
  const out: { i: number; v: number }[][] = []
  let cur: { i: number; v: number }[] = []
  values.forEach((v, i) => {
    if (v == null) {
      if (cur.length) out.push(cur)
      cur = []
    } else cur.push({ i, v })
  })
  if (cur.length) out.push(cur)
  return out
}

/**
 * Thin line chart in the bklit style: 2 px lines with round joins, a soft area wash under the main series, hairline
 * gridlines and a crosshair that snaps to the nearest point and shows every series in one tooltip card. Points are
 * spaced evenly (band centres), so a highlighted point gets a full-width band. Hand-written SVG, no chart library.
 */
export function LineChart({
  points,
  series,
  label,
  yUnit,
  valueUnit,
  scale,
  highlight,
  height = 240,
  format = String,
  extraRows,
  tooltipFooter,
}: LineChartProps) {
  const { ref, width } = useElementWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const gradient = useId()
  const n = points.length
  const plotW = Math.max(0, width - PAD.left - PAD.right)
  const plotH = height - PAD.top - PAD.bottom
  const step = n ? plotW / n : 0
  const x = (i: number) => PAD.left + (i + 0.5) * step
  const y = (v: number) => PAD.top + plotH - (v / scale.max) * plotH
  const base = PAD.top + plotH
  const main = series[0]

  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!step) return
    const box = e.currentTarget.getBoundingClientRect()
    const i = Math.floor((e.clientX - box.left - PAD.left) / step)
    setHover(Math.max(0, Math.min(n - 1, i)))
  }

  const shown = hover ?? null
  const anchorV = shown == null ? null : Math.max(...series.map((s) => s.values[shown] ?? -Infinity))
  const rows: TooltipRow[] =
    shown == null
      ? []
      : [
          ...series.map<TooltipRow>((s) => ({
            kind: s.dashed ? 'dash' : 'line',
            color: s.color,
            label: s.label,
            value: s.values[shown] == null ? 'bez dat' : format(s.values[shown]!),
            unit: s.values[shown] == null ? undefined : valueUnit,
            strong: s.values[shown] != null,
          })),
          ...(extraRows?.(shown) ?? []),
        ]

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          className="block touch-pan-y overflow-visible select-none"
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        >
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={main?.color} stopOpacity="0.12" />
              <stop offset="100%" stopColor={main?.color} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {highlight != null && highlight >= 0 && highlight < n && (
            <rect x={PAD.left + highlight * step + 2} y={PAD.top - 6} width={Math.max(0, step - 4)} height={plotH + 6} rx={6} className="fill-brand-bg" />
          )}

          {/* grid + y ticks */}
          <text x={PAD.left - 8} y={PAD.top - 10} textAnchor="end" className="fill-muted text-[11px]">
            {yUnit}
          </text>
          {scale.ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? 'stroke-line-strong' : 'stroke-line'} strokeWidth={1} shapeRendering="crispEdges" />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[11px] tabular-nums">
                {format(t)}
              </text>
            </g>
          ))}

          {/* x ticks */}
          {points.map((p, i) =>
            p.tick ? (
              <text
                key={p.key}
                x={x(i)}
                y={base + 18}
                textAnchor="middle"
                className={cn('text-[11px] tabular-nums', i === highlight ? 'fill-ink font-semibold' : 'fill-muted')}
              >
                {p.tick}
              </text>
            ) : null,
          )}

          {/* areas under lines, then lines */}
          {series.map((s) =>
            s.area
              ? segments(s.values).map((seg, k) =>
                  seg.length > 1 ? (
                    <path
                      key={`${s.id}-a${k}`}
                      d={`M${x(seg[0].i)},${base} ${seg.map((p) => `L${x(p.i)},${y(p.v)}`).join(' ')} L${x(seg[seg.length - 1].i)},${base}Z`}
                      fill={`url(#${gradient})`}
                    />
                  ) : null,
                )
              : null,
          )}
          {series.map((s) =>
            segments(s.values).map((seg, k) =>
              seg.length > 1 ? (
                <path
                  key={`${s.id}-l${k}`}
                  d={seg.map((p, j) => `${j ? 'L' : 'M'}${x(p.i)},${y(p.v)}`).join(' ')}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={s.dashed ? 1.5 : 2}
                  strokeDasharray={s.dashed ? '3 4' : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : (
                <circle key={`${s.id}-l${k}`} cx={x(seg[0].i)} cy={y(seg[0].v)} r={2.5} fill={s.color} />
              ),
            ),
          )}

          {/* the highlighted point: dot + its value (the one direct label) */}
          {highlight != null && main && main.values[highlight] != null && (
            <g>
              <circle cx={x(highlight)} cy={y(main.values[highlight]!)} r={4} fill={main.color} className="stroke-surface" strokeWidth={2} />
              <text
                x={x(highlight)}
                y={y(main.values[highlight]!) - 10}
                textAnchor="middle"
                className="fill-ink stroke-surface text-[12px] font-semibold tabular-nums"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {format(main.values[highlight]!)}
              </text>
            </g>
          )}

          {/* crosshair */}
          {shown != null && (
            <g pointerEvents="none">
              <line x1={x(shown)} x2={x(shown)} y1={PAD.top - 6} y2={base} className="stroke-ink/25" strokeWidth={1} shapeRendering="crispEdges" />
              {series.map((s) =>
                s.values[shown] == null ? null : (
                  <circle key={s.id} cx={x(shown)} cy={y(s.values[shown]!)} r={4} fill={s.color} className="stroke-surface" strokeWidth={2} />
                ),
              )}
            </g>
          )}

          {/* full-height hit area, so the pointer only needs to be near a day, not on the line */}
          <rect x={PAD.left} y={0} width={plotW} height={height} fill="transparent" />
        </svg>
      )}

      {shown != null && (
        <ChartTooltip
          open
          x={x(shown)}
          y={anchorV != null && Number.isFinite(anchorV) ? Math.max(48, y(anchorV)) : PAD.top + plotH / 2}
          containerWidth={width}
          title={points[shown].title}
          rows={rows}
          footer={tooltipFooter?.(shown)}
        />
      )}

      {/* The same numbers as a table for screen readers and agents; the chart itself is a picture. */}
      {/* sr-only on a wrapper, not the table: a table ignores height: 1px and would stretch the page's scroll height. */}
      <div className="sr-only">
      <table>
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Den</th>
            {series.map((s) => (
              <th key={s.id} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((p, i) => (
            <tr key={p.key}>
              <th scope="row">{p.title}</th>
              {series.map((s) => (
                <td key={s.id}>{s.values[i] == null ? 'bez dat' : `${format(s.values[i]!)} ${valueUnit ?? ''}`}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  )
}

import { useState } from 'react'

/**
 * Gráficos SVG livianos (sin librerías). Una sola serie por gráfico:
 * color de serie único, barras delgadas con extremo redondeado anclado
 * a la línea base, rejilla tenue y tooltip al pasar el mouse o enfocar.
 */
const SERIES = '#257de0'
const NEG = '#d03b3b'
const GRID = '#e2e8f0'
const AXIS = '#94a3b8'
const TEXT2 = '#64748b'

export type Datum = { label: string; value: number; detail?: string }

function niceMax(v: number) {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}
const short = (v: number) => {
  const a = Math.abs(v)
  if (a >= 1e6) return `${(v / 1e6).toFixed(a >= 1e7 ? 0 : 1)} M`
  if (a >= 1e3) return `${(v / 1e3).toFixed(a >= 1e4 ? 0 : 1)} k`
  return String(Math.round(v))
}

/** Barras verticales (p. ej., venta por día). */
export function ColumnChart({ data, title, format, height = 180 }: { data: Datum[]; title: string; format: (v: number) => string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 640, H = height, L = 44, R = 8, T = 8, B = 22
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)))
  const min = Math.min(0, ...data.map((d) => d.value)) < 0 ? -niceMax(-Math.min(...data.map((d) => d.value))) : 0
  const y = (v: number) => T + (H - T - B) * (1 - (v - min) / (max - min))
  const slot = (W - L - R) / Math.max(1, data.length)
  const bw = Math.max(2, Math.min(24, slot - 2))
  const ticks = [min, min + (max - min) / 2, max].filter((v, i, a) => a.indexOf(v) === i)
  const labelEvery = Math.ceil(data.length / 10)
  const h = hover != null ? data[hover] : null
  return (
    <figure className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={t === 0 ? AXIS : GRID} strokeWidth={1} />
            <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill={TEXT2}>{short(t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = L + slot * i + (slot - bw) / 2
          const y0 = y(0), y1 = y(d.value)
          const top = Math.min(y0, y1), hgt = Math.max(1, Math.abs(y0 - y1))
          const r = Math.min(4, bw / 2, hgt)
          const up = d.value >= 0
          // Extremo de datos redondeado; el lado de la base queda recto.
          const path = up
            ? `M${x},${y0} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${y0} Z`
            : `M${x},${y0} V${top + hgt - r} Q${x},${top + hgt} ${x + r},${top + hgt} H${x + bw - r} Q${x + bw},${top + hgt} ${x + bw},${top + hgt - r} V${y0} Z`
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
              tabIndex={0} aria-label={`${d.label}: ${format(d.value)}`} className="outline-none">
              <rect x={L + slot * i} y={T} width={slot} height={H - T - B} fill="transparent" />
              <path d={path} fill={up ? SERIES : NEG} opacity={hover == null || hover === i ? 1 : 0.45} />
              {i % labelEvery === 0 && <text x={x + bw / 2} y={H - 6} textAnchor="middle" fontSize={11} fill={TEXT2}>{d.label}</text>}
            </g>
          )
        })}
      </svg>
      {h && (
        <div className="pointer-events-none absolute top-0 rounded border border-slate-200 bg-white px-2 py-1 text-xs shadow"
          style={{ left: `${Math.min(80, ((L + slot * (hover! + 0.5)) / W) * 100)}%` }}>
          <b>{h.detail ?? h.label}</b><br /><span className="tabular-nums">{format(h.value)}</span>
        </div>
      )}
    </figure>
  )
}

/** Barras horizontales con nombre y valor (p. ej., productos más vendidos). */
export function BarList({ data, format, title }: { data: Datum[]; format: (v: number) => string; title: string }) {
  const max = Math.max(1, ...data.map((d) => d.value))
  return (
    <ul className="flex flex-col gap-1.5" aria-label={title}>
      {data.map((d, i) => (
        <li key={i} className="text-[13px]" title={`${d.label}: ${format(d.value)}`}>
          <div className="flex justify-between gap-2"><span className="truncate">{d.label}</span><span className="shrink-0 tabular-nums text-slate-700">{format(d.value)}</span></div>
          <div className="mt-0.5 h-2 rounded-r bg-slate-100"><div className="h-2 rounded-r" style={{ width: `${Math.max(1, (d.value / max) * 100)}%`, background: SERIES }} /></div>
        </li>
      ))}
    </ul>
  )
}

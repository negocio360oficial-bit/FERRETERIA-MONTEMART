import { useState, type ReactNode } from 'react'
import { FileDown, FileSpreadsheet, Printer } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { formatMoney } from '@/lib/money'
import { Button, Card, Field, Input, Select, cx } from '@/components/ui'
import { useBranches } from '@/modules/empresa/api'
import { formatQty } from '@/modules/inventario/api'
import { monthStart, todayIn } from '@/modules/finanzas/api'
import { exportCsv, exportExcel, printReport, type ExportCell, type ExportCol, type ExportSpec } from './export'

/** Rango de fechas y sucursal compartido por los reportes. */
export function useReportRange() {
  const { timezone } = useActiveCompany()
  const today = todayIn(timezone)
  const [from, setFrom] = useState(monthStart(today))
  const [to, setTo] = useState(today)
  const [branch, setBranch] = useState('')
  return { today, from, to, branch, setFrom, setTo, setBranch }
}
export type ReportRange = ReturnType<typeof useReportRange>

function shiftMonth(ymd: string, delta: number) {
  const [y, m] = ymd.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return d.toISOString().slice(0, 10)
}
function monthEnd(ymd: string) {
  const d = new Date(`${shiftMonth(ymd, 1)}T00:00:00Z`)
  d.setUTCDate(0)
  return d.toISOString().slice(0, 10)
}

export function RangeFilters({ r, children, noBranch }: { r: ReportRange; children?: ReactNode; noBranch?: boolean }) {
  const { companyId } = useActiveCompany()
  const branches = useBranches(companyId)
  const presets: Array<[string, string, string]> = [
    ['Hoy', r.today, r.today],
    ['Este mes', monthStart(r.today), r.today],
    ['Mes anterior', shiftMonth(r.today, -1), monthEnd(shiftMonth(r.today, -1))],
    ['Este año', `${r.today.slice(0, 4)}-01-01`, r.today],
  ]
  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Desde">{(i) => <Input id={i} type="date" value={r.from} max={r.to} onChange={(e) => r.setFrom(e.target.value)} />}</Field>
        <Field label="Hasta">{(i) => <Input id={i} type="date" value={r.to} min={r.from} onChange={(e) => r.setTo(e.target.value)} />}</Field>
        {!noBranch && (
          <Field label="Sucursal">{(i) => (
            <Select id={i} value={r.branch} onChange={(e) => r.setBranch(e.target.value)}>
              <option value="">Todas</option>
              {branches.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          )}</Field>
        )}
        {children}
        <div className="flex flex-wrap gap-1">
          {presets.map(([l, f, t]) => (
            <button key={l} type="button" onClick={() => { r.setFrom(f); r.setTo(t) }}
              className={cx('rounded border px-2 py-1 text-xs', r.from === f && r.to === t ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-300 text-slate-600 hover:bg-slate-50')}>{l}</button>
          ))}
        </div>
      </div>
    </Card>
  )
}

/** Formato de celda para pantalla e impresión. */
export function useCellFormat() {
  const { money } = useActiveCompany()
  return (v: ExportCell, c: ExportCol) => {
    if (v == null || v === '') return c.kind && c.kind !== 'text' ? '—' : ''
    if (c.kind === 'money') return formatMoney(Number(v), money)
    if (c.kind === 'qty') return formatQty(Number(v))
    if (c.kind === 'pct') return `${Number(v).toFixed(2)} %`
    return String(v)
  }
}

/**
 * Botones de exportación. Los datos ya fueron autorizados por el servidor;
 * exportar requiere además el permiso reportes.exportar.
 */
export function ExportBar({ spec, disabled }: { spec: ExportSpec; disabled?: boolean }) {
  const { can, company } = useActiveCompany()
  const fmt = useCellFormat()
  if (!can('reportes.exportar')) return null
  const off = disabled || spec.rows.length === 0
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" disabled={off} icon={<FileDown className="size-4" />} onClick={() => exportCsv(spec)}>CSV</Button>
      <Button variant="secondary" disabled={off} icon={<FileSpreadsheet className="size-4" />} onClick={() => exportExcel(spec)}>Excel</Button>
      <Button variant="secondary" disabled={off} icon={<Printer className="size-4" />} onClick={() => printReport({ ...spec, company: company.company_name, fmt })}>PDF / imprimir</Button>
    </div>
  )
}

/** Tabla de reporte a partir de la misma especificación que se exporta. */
export function ReportTable({ spec, onRow }: { spec: ExportSpec; onRow?: (i: number) => void }) {
  const fmt = useCellFormat()
  const num = (c: ExportCol) => c.kind && c.kind !== 'text'
  if (!spec.rows.length) return <p className="py-8 text-center text-sm text-slate-500">Sin datos en el periodo seleccionado</p>
  return (
    <div className="max-h-[65vh] overflow-auto rounded border border-slate-200">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-slate-100 text-xs uppercase text-slate-600">
          <tr>{spec.cols.map((c) => <th key={c.header} className={cx('whitespace-nowrap px-2 py-1.5', num(c) ? 'text-right' : 'text-left')}>{c.header}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {spec.rows.map((r, i) => (
            <tr key={i} className={cx(onRow && 'cursor-pointer hover:bg-blue-50')} onClick={onRow ? () => onRow(i) : undefined}>
              {spec.cols.map((c, k) => <td key={k} className={cx('px-2 py-1', num(c) && 'text-right tabular-nums')}>{fmt(r[k], c)}</td>)}
            </tr>
          ))}
        </tbody>
        {spec.totals && (
          <tfoot className="sticky bottom-0 bg-white font-semibold">
            <tr className="border-t-2 border-slate-300">{spec.cols.map((c, k) => <td key={k} className={cx('px-2 py-1.5', num(c) && 'text-right tabular-nums')}>{fmt(spec.totals![k], c)}</td>)}</tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

export function Kpi({ label, value, tone = 'text-slate-900', hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <p className="text-xs uppercase text-slate-500">{label}</p>
      <p className={cx('text-2xl font-bold tabular-nums', tone)}>{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

export const rangeLabel = (from: string, to: string) => `Del ${from.split('-').reverse().join('/')} al ${to.split('-').reverse().join('/')}`

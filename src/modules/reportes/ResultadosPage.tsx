import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatMoney } from '@/lib/money'
import { Card, ErrorBox, PageHeader, Spinner, cx } from '@/components/ui'
import { useProfit } from './api'
import type { ExportSpec } from './export'
import { ExportBar, Kpi, RangeFilters, ReportTable, rangeLabel, useReportRange } from './common'

/** Estado de resultados: ventas netas − costo de ventas = utilidad bruta; + otros ingresos − gastos = utilidad neta. */
export default function ResultadosPage() {
  const { companyId, money } = useActiveCompany()
  const r = useReportRange()
  const q = useProfit(companyId, r.from, r.to, r.branch)
  const d = q.data
  const fm = (v: number | string | null | undefined) => formatMoney(Number(v ?? 0), money)

  const spec = ((): ExportSpec => {
    const rows: Array<[string, number | string | null]> = d ? [
      ['Ventas netas (sin IVA, menos devoluciones)', d.net_sales],
      ['(−) Costo de lo vendido', d.cost_of_sales],
      ['= Utilidad bruta', d.gross_profit],
      ...d.income_by_category.map((c): [string, number | string] => [`(+) ${c.category}`, c.amount]),
      ['(+) Total otros ingresos', d.other_income],
      ...d.expenses_by_category.map((c): [string, number | string] => [`(−) ${c.category}`, c.amount]),
      ['(−) Total gastos', d.expenses],
      ['= Utilidad neta', d.net_profit],
    ] : []
    return {
      title: 'Estado de resultados', subtitle: `${rangeLabel(r.from, r.to)} · IVA cobrado (no es ingreso): ${fm(d?.tax)}`,
      filename: `estado-resultados_${r.from}_${r.to}`, cols: [{ header: 'Concepto' }, { header: 'Importe', kind: 'money' }], rows,
    }
  })()

  const monthly: ExportSpec = {
    title: 'Resultados por mes', filename: `resultados-mensuales_${r.from}_${r.to}`,
    cols: [{ header: 'Mes' }, { header: 'Ventas netas', kind: 'money' }, { header: 'Costo', kind: 'money' }, { header: 'Utilidad bruta', kind: 'money' },
      { header: 'Otros ingresos', kind: 'money' }, { header: 'Gastos', kind: 'money' }, { header: 'Utilidad neta', kind: 'money' }],
    rows: (d?.months ?? []).map((m) => [m.month.split('-').reverse().join('/'), m.net_sales, m.cost_of_sales, m.gross_profit, m.other_income, m.expenses, m.net_profit]),
  }

  return (
    <>
      <PageHeader title="Estado de resultados" subtitle="Utilidad bruta y neta del periodo, calculada en el servidor" actions={<ExportBar spec={spec} />} />
      <RangeFilters r={r} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Kpi label="Ventas netas" value={fm(d.net_sales)} hint={`${d.sales_count} ventas`} />
            <Kpi label="Utilidad bruta" value={fm(d.gross_profit)} tone={Number(d.gross_profit) < 0 ? 'text-red-700' : 'text-emerald-700'}
              hint={d.gross_margin != null ? `Margen ${Number(d.gross_margin).toFixed(2)} %` : undefined} />
            <Kpi label="Gastos" value={fm(d.expenses)} tone="text-red-700" />
            <Kpi label="Utilidad neta" value={fm(d.net_profit)} tone={Number(d.net_profit) < 0 ? 'text-red-700' : 'text-emerald-700'}
              hint={d.net_margin != null ? `Margen ${Number(d.net_margin).toFixed(2)} %` : undefined} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Estado de resultados">
              <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
                {spec.rows.map(([l, v], i) => {
                  const strong = String(l).startsWith('=')
                  return <tr key={i} className={cx(strong && 'bg-slate-50 font-semibold')}><td className={cx('py-1.5', !strong && !String(l).startsWith('Ventas') && 'pl-3')}>{l}</td>
                    <td className={cx('text-right tabular-nums', strong && Number(v) < 0 && 'text-red-700')}>{fm(v)}</td></tr>
                })}
              </tbody></table>
              <p className="mt-2 text-xs text-slate-500">Las ventas se cuentan por su fecha y netas de devoluciones. El costo es el costo promedio al momento de vender. Los gastos e ingresos son los registrados en Finanzas (no anulados).</p>
            </Card>
            <Card title="Por mes" actions={<ExportBar spec={monthly} />}><ReportTable spec={monthly} /></Card>
          </div>
        </>
      )}
    </>
  )
}

import { useMemo, useState } from 'react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatMoney } from '@/lib/money'
import { Card, ErrorBox, Field, Input, PageHeader, Spinner } from '@/components/ui'
import { formatQty } from '@/modules/inventario/api'
import { useSalesByProduct } from './api'
import type { ExportSpec } from './export'
import { ExportBar, Kpi, RangeFilters, ReportTable, rangeLabel, useReportRange } from './common'

/** Productos vendidos en el periodo: cantidades netas de devoluciones, venta sin IVA y, con permiso, costo y utilidad. */
export default function ProductosVendidosPage() {
  const { companyId, money } = useActiveCompany()
  const r = useReportRange()
  const [text, setText] = useState('')
  const q = useSalesByProduct(companyId, r.from, r.to, r.branch)
  const d = q.data
  const costs = !!d?.show_costs

  const spec = useMemo<ExportSpec>(() => {
    const t = text.trim().toLowerCase()
    const rows = (d?.rows ?? []).filter((x) => !t || x.description.toLowerCase().includes(t) || x.code.toLowerCase().includes(t))
    return {
      title: 'Productos vendidos', subtitle: `${rangeLabel(r.from, r.to)} · Importes netos de devoluciones; venta sin IVA`,
      filename: `productos-vendidos_${r.from}_${r.to}`,
      cols: [
        { header: 'Código' }, { header: 'Producto' }, { header: 'Categoría' }, { header: 'Ventas', kind: 'int' },
        { header: 'Vendido', kind: 'qty' }, { header: 'Devuelto', kind: 'qty' }, { header: 'Neto', kind: 'qty' },
        { header: 'Venta sin IVA', kind: 'money' }, { header: 'IVA', kind: 'money' }, { header: 'Total', kind: 'money' },
        ...(costs ? [{ header: 'Costo', kind: 'money' as const }, { header: 'Utilidad', kind: 'money' as const }, { header: 'Margen %', kind: 'pct' as const }] : []),
      ],
      rows: rows.map((x) => [x.code, x.description, x.category ?? '', x.sales, x.qty, x.returned, x.net_qty, x.revenue, x.tax, x.total,
        ...(costs ? [x.cost, x.profit, x.margin] : [])]),
      totals: t ? undefined : ['', 'Total', '', null, null, null, d?.totals.net_qty, d?.totals.revenue, d?.totals.tax, d?.totals.total,
        ...(costs ? [d?.totals.cost, d?.totals.profit, d?.totals.margin] : [])],
    }
  }, [d, text, r.from, r.to, costs])

  return (
    <>
      <PageHeader title="Productos vendidos" subtitle="Calculado en el servidor a partir de las ventas completadas (las anuladas no cuentan)" actions={<ExportBar spec={spec} />} />
      <RangeFilters r={r}>
        <Field label="Buscar">{(i) => <Input id={i} placeholder="Código o nombre…" value={text} onChange={(e) => setText(e.target.value)} />}</Field>
      </RangeFilters>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Kpi label="Productos distintos" value={String(d.rows.length)} />
            <Kpi label="Unidades netas" value={formatQty(d.totals.net_qty)} />
            <Kpi label="Venta sin IVA" value={formatMoney(Number(d.totals.revenue), money)} />
            {costs ? <Kpi label="Utilidad bruta" value={formatMoney(Number(d.totals.profit), money)} tone={Number(d.totals.profit) < 0 ? 'text-red-700' : 'text-emerald-700'}
              hint={d.totals.margin != null ? `Margen ${Number(d.totals.margin).toFixed(2)} %` : undefined} />
              : <Kpi label="Total con IVA" value={formatMoney(Number(d.totals.total), money)} />}
          </div>
          <Card><ReportTable spec={spec} /></Card>
          {!costs && <p className="mt-2 text-xs text-slate-500">Su rol no tiene permiso para ver costos; la utilidad no se muestra.</p>}
        </>
      )}
    </>
  )
}

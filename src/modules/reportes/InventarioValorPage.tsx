import { useMemo, useState } from 'react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatMoney } from '@/lib/money'
import { Card, ErrorBox, Field, Input, PageHeader, Select, Spinner } from '@/components/ui'
import { formatQty, useWarehouses } from '@/modules/inventario/api'
import { todayIn } from '@/modules/finanzas/api'
import { useInventoryValue } from './api'
import type { ExportSpec } from './export'
import { ExportBar, Kpi, ReportTable } from './common'

/** Inventario valorizado a costo promedio y a precio de la lista 1. */
export default function InventarioValorPage() {
  const { companyId, money, timezone } = useActiveCompany()
  const [wh, setWh] = useState('')
  const [text, setText] = useState('')
  const whs = useWarehouses(companyId)
  const q = useInventoryValue(companyId, wh)
  const d = q.data
  const costs = !!d?.show_costs

  const spec = useMemo<ExportSpec>(() => {
    const t = text.trim().toLowerCase()
    const rows = (d?.rows ?? []).filter((x) => !t || x.name.toLowerCase().includes(t) || x.code.toLowerCase().includes(t))
    const whName = whs.data?.find((w) => w.id === wh)?.name
    return {
      title: 'Inventario valorizado', subtitle: `${whName ? `Almacén ${whName}` : 'Todos los almacenes'} · Existencias al momento de generar`,
      filename: `inventario-valorizado_${todayIn(timezone)}`,
      cols: [{ header: 'Código' }, { header: 'Producto' }, { header: 'Categoría' }, { header: 'Unidad' }, { header: 'Existencia', kind: 'qty' },
        ...(costs ? [{ header: 'Costo prom.', kind: 'money' as const }, { header: 'Valor a costo', kind: 'money' as const }] : []),
        { header: 'Precio 1', kind: 'money' }, { header: 'Valor a precio', kind: 'money' }],
      rows: rows.map((x) => [x.code, x.name, x.category ?? '', x.unit_code ?? '', x.qty, ...(costs ? [x.avg_cost, x.cost_value] : []), x.price1, x.retail_value]),
      totals: t ? undefined : ['', 'Total', '', '', d?.totals.units, ...(costs ? [null, d?.totals.cost_value] : []), null, d?.totals.retail_value],
    }
  }, [d, text, wh, whs.data, costs, timezone])

  return (
    <>
      <PageHeader title="Inventario valorizado" subtitle="Existencias por producto con su valor a costo promedio y a precio de venta" actions={<ExportBar spec={spec} />} />
      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Almacén">{(i) => (
            <Select id={i} value={wh} onChange={(e) => setWh(e.target.value)}>
              <option value="">Todos</option>
              {whs.data?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          )}</Field>
          <Field label="Buscar">{(i) => <Input id={i} placeholder="Código o nombre…" value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        </div>
      </Card>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Kpi label="Productos con existencia" value={String(d.totals.products)} hint={`${formatQty(d.totals.units)} unidades`} />
            {costs && <Kpi label="Valor a costo" value={formatMoney(Number(d.totals.cost_value), money)} />}
            <Kpi label="Valor a precio de venta" value={formatMoney(Number(d.totals.retail_value), money)} />
            <Kpi label="Bajo mínimo / negativos" value={`${d.totals.below_min} / ${d.totals.negative}`} tone={d.totals.negative ? 'text-red-700' : 'text-slate-900'} />
          </div>
          <Card><ReportTable spec={spec} /></Card>
          {!costs && <p className="mt-2 text-xs text-slate-500">Su rol no tiene permiso para ver costos; se muestra solo el valor a precio de venta.</p>}
        </>
      )}
    </>
  )
}

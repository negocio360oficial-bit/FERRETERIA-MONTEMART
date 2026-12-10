import { useState } from 'react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatMoney } from '@/lib/money'
import { Card, ErrorBox, Field, PageHeader, Select, Spinner } from '@/components/ui'
import { ColumnChart } from '@/components/charts'
import { GROUP_LABEL, useSalesSummary, type SummaryGroup } from './api'
import type { ExportSpec } from './export'
import { ExportBar, Kpi, RangeFilters, ReportTable, rangeLabel, useReportRange } from './common'

const GROUPS: SummaryGroup[] = ['day', 'month', 'user', 'register', 'branch', 'category', 'customer']

/** Ventas y ganancias agrupadas (por día, mes, vendedor, caja, sucursal, categoría o cliente). */
export default function GananciasPage() {
  const { companyId, money } = useActiveCompany()
  const r = useReportRange()
  const [group, setGroup] = useState<SummaryGroup>('day')
  const q = useSalesSummary(companyId, r.from, r.to, r.branch, group)
  const d = q.data
  const costs = !!d?.show_costs
  const label = (k: string | null) => (group === 'day' && k ? k.split('-').reverse().join('/') : k ?? '')

  const spec: ExportSpec = {
    title: `Ventas y ganancias por ${GROUP_LABEL[group].toLowerCase()}`, subtitle: `${rangeLabel(r.from, r.to)} · Venta neta sin IVA, descontando devoluciones`,
    filename: `ganancias-${group}_${r.from}_${r.to}`,
    cols: [
      { header: GROUP_LABEL[group] }, { header: 'Ventas', kind: 'int' }, { header: 'Venta sin IVA', kind: 'money' }, { header: 'IVA', kind: 'money' }, { header: 'Total', kind: 'money' },
      ...(costs ? [{ header: 'Costo', kind: 'money' as const }, { header: 'Utilidad', kind: 'money' as const }, { header: 'Margen %', kind: 'pct' as const }] : []),
    ],
    rows: (d?.rows ?? []).map((x) => [label(x.label), x.sales, x.revenue, x.tax, x.total, ...(costs ? [x.cost, x.profit, x.margin] : [])]),
    totals: ['Total', d?.totals.sales, d?.totals.revenue, d?.totals.tax, d?.totals.total,
      ...(costs ? [d?.totals.cost, d?.totals.profit, Number(d?.totals.revenue) > 0 ? (Number(d?.totals.profit) * 100) / Number(d?.totals.revenue) : null] : [])],
  }

  const timeGroup = group === 'day' || group === 'month'
  const chart = (d?.rows ?? []).map((x) => ({
    label: group === 'day' ? x.key.slice(8, 10) : group === 'month' ? x.key.slice(5, 7) + '/' + x.key.slice(2, 4) : String(x.label ?? ''),
    detail: label(x.label), value: Number(costs ? x.profit : x.revenue),
  }))

  return (
    <>
      <PageHeader title="Ganancias de ventas" subtitle="Calculado en el servidor; la utilidad solo se muestra a roles con permiso de ver costos" actions={<ExportBar spec={spec} />} />
      <RangeFilters r={r}>
        <Field label="Agrupar por">{(i) => (
          <Select id={i} value={group} onChange={(e) => setGroup(e.target.value as SummaryGroup)}>
            {GROUPS.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
          </Select>
        )}</Field>
      </RangeFilters>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Kpi label="Ventas" value={String(d.totals.sales)} />
            <Kpi label="Venta sin IVA" value={formatMoney(Number(d.totals.revenue), money)} />
            {costs && <Kpi label="Costo de lo vendido" value={formatMoney(Number(d.totals.cost), money)} />}
            {costs ? <Kpi label="Utilidad bruta" value={formatMoney(Number(d.totals.profit), money)} tone={Number(d.totals.profit) < 0 ? 'text-red-700' : 'text-emerald-700'} />
              : <Kpi label="Total con IVA" value={formatMoney(Number(d.totals.total), money)} />}
          </div>
          {timeGroup && chart.length > 1 && (
            <Card className="mb-4" title={`${costs ? 'Utilidad bruta' : 'Venta sin IVA'} por ${GROUP_LABEL[group].toLowerCase()}`}>
              <ColumnChart data={chart} title={`${costs ? 'Utilidad bruta' : 'Venta sin IVA'} por ${GROUP_LABEL[group].toLowerCase()}`} format={(v) => formatMoney(v, money)} />
            </Card>
          )}
          <Card><ReportTable spec={spec} /></Card>
          {!costs && <p className="mt-2 text-xs text-slate-500">Su rol no tiene permiso para ver costos; se muestran solo importes de venta.</p>}
        </>
      )}
    </>
  )
}

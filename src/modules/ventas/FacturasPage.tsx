import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatDateTime } from '@/lib/money'
import { Button, Card, ErrorBox, Field, Input, PageHeader, Select, Spinner, cx } from '@/components/ui'
import { ExportBar, RangeFilters, ReportTable, rangeLabel, useReportRange } from '@/modules/reportes/common'
import type { ExportSpec } from '@/modules/reportes/export'
import { SaleDetail } from './VentasPage'

type Inv = { id: string; number: string; status: string; customer_name: string; customer_tax_id: string | null; subtotal: number; discount_total: number
  tax_total: number; total: number; created_at: string; branches: { name: string } | null }
type Ret = { id: string; number: string; reason: string; refund_amount: number; created_at: string; sale_id: string; sales: { number: string; doc_type: string; customer_name: string } | null }

/** Utilidad local: inicio y fin del día en la zona de la empresa, como ISO. */
function dayBounds(from: string, to: string, tz: string) {
  const offset = (ymd: string) => {
    // Desfase de la zona para esa fecha (p. ej., -06:00 en Managua)
    const d = new Date(`${ymd}T12:00:00Z`)
    const local = new Date(d.toLocaleString('en-US', { timeZone: tz }))
    const utc = new Date(d.toLocaleString('en-US', { timeZone: 'UTC' }))
    return utc.getTime() - local.getTime()
  }
  const start = new Date(new Date(`${from}T00:00:00Z`).getTime() + offset(from)).toISOString()
  const end = new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000 + offset(to)).toISOString()
  return { start, end }
}

/** Catálogo de facturas emitidas y notas de devolución, con reimpresión y exportación. */
export default function FacturasPage() {
  const { companyId, timezone } = useActiveCompany()
  const r = useReportRange()
  const [tab, setTab] = useState<'facturas' | 'devoluciones'>('facturas')
  const [status, setStatus] = useState('')
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const { start, end } = dayBounds(r.from, r.to, timezone)
  const clean = q.replace(/[%,()]/g, '')

  const inv = useQuery({
    queryKey: ['invoices', companyId, start, end, r.branch, status, clean],
    enabled: tab === 'facturas',
    queryFn: async () => {
      let s = supabase.from('sales').select('id,number,status,customer_name,customer_tax_id,subtotal,discount_total,tax_total,total,created_at,branches(name)')
        .eq('company_id', companyId).eq('doc_type', 'factura').gte('created_at', start).lt('created_at', end).order('created_at', { ascending: false }).limit(1000)
      if (r.branch) s = s.eq('branch_id', r.branch)
      if (status) s = s.eq('status', status)
      if (clean) s = s.or(`number.ilike.%${clean}%,customer_name.ilike.%${clean}%,customer_tax_id.ilike.%${clean}%`)
      const { data, error } = await s
      if (error) throw error
      return data as unknown as Inv[]
    },
  })
  const rets = useQuery({
    queryKey: ['returns_catalog', companyId, start, end, r.branch],
    enabled: tab === 'devoluciones',
    queryFn: async () => {
      let s = supabase.from('sale_returns').select('id,number,reason,refund_amount,created_at,sale_id,sales(number,doc_type,customer_name)')
        .eq('company_id', companyId).gte('created_at', start).lt('created_at', end).order('created_at', { ascending: false }).limit(1000)
      if (r.branch) s = s.eq('branch_id', r.branch)
      const { data, error } = await s
      if (error) throw error
      return data as unknown as Ret[]
    },
  })

  const invRows = inv.data ?? []
  const valid = invRows.filter((x) => x.status === 'completada')
  const sum = (k: keyof Inv) => valid.reduce((t, x) => t + Number(x[k]), 0)
  const invSpec: ExportSpec = {
    title: 'Catálogo de facturas', subtitle: `${rangeLabel(r.from, r.to)} · Totales solo de facturas vigentes`, filename: `facturas_${r.from}_${r.to}`,
    cols: [{ header: 'Número' }, { header: 'Fecha' }, { header: 'Cliente' }, { header: 'RUC / cédula' }, { header: 'Sucursal' }, { header: 'Estado' },
      { header: 'Subtotal', kind: 'money' }, { header: 'Descuento', kind: 'money' }, { header: 'IVA', kind: 'money' }, { header: 'Total', kind: 'money' }],
    rows: invRows.map((x) => [x.number, formatDateTime(x.created_at, timezone), x.customer_name, x.customer_tax_id ?? '', x.branches?.name ?? '', x.status,
      x.subtotal, x.discount_total, x.tax_total, x.total]),
    totals: ['Total', `${valid.length} vigentes`, '', '', '', '', sum('subtotal'), sum('discount_total'), sum('tax_total'), sum('total')],
  }

  const retRows = rets.data ?? []
  const retSpec: ExportSpec = {
    title: 'Notas de devolución', subtitle: rangeLabel(r.from, r.to), filename: `devoluciones_${r.from}_${r.to}`,
    cols: [{ header: 'Número' }, { header: 'Fecha' }, { header: 'Documento origen' }, { header: 'Cliente' }, { header: 'Motivo' }, { header: 'Reembolso', kind: 'money' }],
    rows: retRows.map((x) => [x.number, formatDateTime(x.created_at, timezone), x.sales ? `${x.sales.doc_type === 'factura' ? 'Factura' : 'Ticket'} ${x.sales.number}` : '',
      x.sales?.customer_name ?? '', x.reason, x.refund_amount]),
    totals: ['Total', '', '', '', '', retRows.reduce((t, x) => t + Number(x.refund_amount), 0)],
  }

  const active = tab === 'facturas' ? inv : rets
  return (
    <>
      <PageHeader title="Catálogo de facturas" subtitle="Documentos emitidos; haga clic en una factura para verla o reimprimirla" actions={<ExportBar spec={tab === 'facturas' ? invSpec : retSpec} />} />
      <RangeFilters r={r}>
        {tab === 'facturas' && (
          <>
            <Field label="Estado">{(i) => (
              <Select id={i} value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Todas</option><option value="completada">Vigentes</option><option value="anulada">Anuladas</option>
              </Select>
            )}</Field>
            <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); setQ(text.trim()) }}>
              <Field label="Buscar">{(i) => <Input id={i} placeholder="Número, cliente o RUC…" value={text} onChange={(e) => setText(e.target.value)} />}</Field>
              <Button type="submit" variant="secondary" icon={<Search className="size-4" />}>Buscar</Button>
            </form>
          </>
        )}
      </RangeFilters>
      <div role="tablist" className="mb-2 flex gap-1 border-b border-slate-300">
        {(['facturas', 'devoluciones'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={cx('-mb-px rounded-t border px-3 py-1.5 text-sm', tab === t ? 'border-slate-300 border-b-white bg-white font-semibold text-blue-800' : 'border-transparent text-slate-600 hover:bg-slate-100')}>
            {t === 'facturas' ? 'Facturas' : 'Notas de devolución'}
          </button>
        ))}
      </div>
      <Card>
        {active.isLoading ? <Spinner /> : active.error ? <ErrorBox error={friendlyError(active.error)} /> : tab === 'facturas'
          ? <ReportTable spec={invSpec} onRow={(i) => setOpen(invRows[i].id)} />
          : <ReportTable spec={retSpec} onRow={(i) => setOpen(retRows[i].sale_id)} />}
        {(active.data?.length ?? 0) >= 1000 && <p className="mt-2 text-xs text-amber-700">Se muestran los primeros 1000 documentos; reduzca el rango de fechas.</p>}
      </Card>
      {open && <SaleDetail id={open} onClose={() => { setOpen(null); void inv.refetch() }} />}
    </>
  )
}

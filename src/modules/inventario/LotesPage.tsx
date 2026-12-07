import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { Badge, Card, cx, DataTable, ErrorBox, PageHeader, Select, Spinner } from '@/components/ui'
import { formatQty, useWarehouses, warehouseLabel } from './api'

type Lot = { id: string; lot_number: string; exp_date: string | null; qty_available: number; qty_received: number; warehouse_id: string; products: { code: string; name: string } | null }
const FILTERS: Array<[string, string]> = [['vigentes', 'Con existencia'], ['por_vencer', 'Por vencer (30 días)'], ['vencidos', 'Caducados'], ['todos', 'Todos']]
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Managua' })
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }

export default function LotesPage() {
  const { companyId } = useActiveCompany()
  const [params, setParams] = useSearchParams()
  const filter = FILTERS.find(([f]) => f === params.get('f'))?.[0] ?? 'vigentes'
  const whs = useWarehouses(companyId)
  const [wh, setWh] = useState('')

  const lots = useQuery({
    queryKey: ['lots', companyId, filter, wh],
    queryFn: async () => {
      const t = today()
      let qb = supabase.from('product_lots').select('id,lot_number,exp_date,qty_available,qty_received,warehouse_id,products(code,name)')
        .eq('company_id', companyId).order('exp_date', { ascending: true, nullsFirst: false }).limit(500)
      if (filter !== 'todos') qb = qb.gt('qty_available', 0)
      if (filter === 'por_vencer') qb = qb.gte('exp_date', t).lte('exp_date', addDays(t, 30))
      if (filter === 'vencidos') qb = qb.lt('exp_date', t)
      if (wh) qb = qb.eq('warehouse_id', wh)
      const { data, error } = await qb
      if (error) throw error
      return data as unknown as Lot[]
    },
  })
  const t = today()
  const whName = (id: string) => { const w = whs.data?.find((x) => x.id === id); return w ? warehouseLabel(w) : '—' }

  return (
    <>
      <PageHeader title="Productos con lote y caducidad" subtitle="Las salidas descuentan primero el lote que vence antes" />
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {FILTERS.map(([f, label]) => (
            <button key={f} onClick={() => setParams(f === 'vigentes' ? {} : { f })}
              className={cx('rounded-full border px-3 py-1 text-sm', f === filter ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50')}>{label}</button>
          ))}
          <Select aria-label="Bodega" className="ml-auto max-w-xs" value={wh} onChange={(e) => setWh(e.target.value)}>
            <option value="">Todas las bodegas</option>
            {whs.data?.map((w) => <option key={w.id} value={w.id}>{warehouseLabel(w)}</option>)}
          </Select>
        </div>
        {lots.isLoading ? <Spinner /> : lots.error ? <ErrorBox error={friendlyError(lots.error)} /> : (
          <DataTable rows={lots.data ?? []} rowKey={(r) => r.id} empty="Sin lotes en este filtro"
            columns={[
              { key: 'p', header: 'Producto', cell: (r) => <span><span className="font-mono text-xs text-slate-500">{r.products?.code}</span> {r.products?.name}</span> },
              { key: 'l', header: 'Lote', cell: (r) => <span className="font-mono">{r.lot_number}</span> },
              { key: 'e', header: 'Caducidad', cell: (r) => !r.exp_date ? '—' : (
                <span className="flex items-center gap-2">{r.exp_date}
                  {r.exp_date < t ? <Badge tone="red">Caducado</Badge> : r.exp_date <= addDays(t, 30) ? <Badge tone="amber">Por vencer</Badge> : null}
                </span>
              ) },
              { key: 'w', header: 'Bodega', cell: (r) => whName(r.warehouse_id), hideOnCard: true },
              { key: 'q', header: 'Disponible', className: 'text-right', cell: (r) => <b>{formatQty(r.qty_available)}</b> },
              { key: 'r', header: 'Recibido', className: 'text-right', cell: (r) => formatQty(r.qty_received), hideOnCard: true },
            ]} />
        )}
      </Card>
    </>
  )
}

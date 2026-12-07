import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatDateTime, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, PageHeader, Select, Spinner } from '@/components/ui'
import { ProductPicker } from './ProductPicker'
import { formatQty, MOVEMENT_LABEL, useWarehouses, warehouseLabel } from './api'

type Mov = {
  id: number; created_at: string; movement_type: string; quantity: number; qty_before: number; qty_after: number; unit_cost: number
  document_number: string | null; notes: string | null; warehouse_id: string; product_lots: { lot_number: string } | null
}
const PAGE = 50

export default function KardexPage() {
  const { companyId, can, money, timezone } = useActiveCompany()
  const [params, setParams] = useSearchParams()
  const productId = params.get('producto') ?? ''
  const wh = params.get('bodega') ?? ''
  const whs = useWarehouses(companyId)
  const [limit, setLimit] = useState(PAGE)
  const seeCost = can('productos.ver_costos')

  const product = useQuery({
    queryKey: ['kardex_product', productId],
    enabled: !!productId,
    queryFn: async () => {
      const { data, error } = await supabase.from('products').select('id,code,name,product_units(code)').eq('id', productId).single()
      if (error) throw error
      return data as unknown as { id: string; code: string; name: string; product_units: { code: string } | null }
    },
  })

  const movs = useQuery({
    queryKey: ['kardex', productId, wh, limit],
    enabled: !!productId,
    queryFn: async () => {
      let qb = supabase.from('inventory_movements')
        .select('id,created_at,movement_type,quantity,qty_before,qty_after,unit_cost,document_number,notes,warehouse_id,product_lots(lot_number)')
        .eq('product_id', productId).order('id', { ascending: false }).limit(limit)
      if (wh) qb = qb.eq('warehouse_id', wh)
      const { data, error } = await qb
      if (error) throw error
      return data as unknown as Mov[]
    },
  })

  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k)
    setParams(next)
    setLimit(PAGE)
  }
  const whName = (id: string) => { const w = whs.data?.find((x) => x.id === id); return w ? warehouseLabel(w) : '—' }

  return (
    <>
      <PageHeader title="Kárdex de producto" subtitle="Historial inmutable de movimientos con saldo antes y después" />
      <Card>
        <div className="grid gap-2 md:grid-cols-3">
          <div className="md:col-span-2"><ProductPicker companyId={companyId} filter={(p) => !p.is_kit && !p.is_service} onPick={(p) => set({ producto: p.id })} placeholder="Busque el producto…" /></div>
          <Select aria-label="Bodega" value={wh} onChange={(e) => set({ bodega: e.target.value })}>
            <option value="">Todas las bodegas</option>
            {whs.data?.map((w) => <option key={w.id} value={w.id}>{warehouseLabel(w)}</option>)}
          </Select>
        </div>
        {product.data && <p className="mt-3 text-lg font-semibold"><span className="font-mono text-sm text-slate-500">{product.data.code}</span> {product.data.name}</p>}
      </Card>
      {productId && (
        <Card className="mt-4">
          {movs.isLoading ? <Spinner /> : movs.error ? <ErrorBox error={friendlyError(movs.error)} /> : (
            <>
              <DataTable rows={movs.data ?? []} rowKey={(r) => String(r.id)} empty="Este producto no tiene movimientos"
                columns={[
                  { key: 'f', header: 'Fecha', cell: (r) => formatDateTime(r.created_at, timezone) },
                  { key: 't', header: 'Movimiento', cell: (r) => <Badge tone={Number(r.quantity) > 0 ? 'green' : 'red'}>{MOVEMENT_LABEL[r.movement_type] ?? r.movement_type}</Badge> },
                  { key: 'd', header: 'Documento', cell: (r) => <span className="font-mono text-xs">{r.document_number ?? '—'}</span> },
                  ...(!wh ? [{ key: 'w', header: 'Bodega', cell: (r: Mov) => whName(r.warehouse_id), hideOnCard: true }] : []),
                  { key: 'l', header: 'Lote', cell: (r) => r.product_lots?.lot_number ?? '—', hideOnCard: true },
                  { key: 'a', header: 'Antes', className: 'text-right', cell: (r) => formatQty(r.qty_before), hideOnCard: true },
                  { key: 'q', header: 'Cantidad', className: 'text-right', cell: (r) => <b className={Number(r.quantity) > 0 ? 'text-emerald-700' : 'text-red-600'}>{Number(r.quantity) > 0 ? '+' : ''}{formatQty(r.quantity)}</b> },
                  { key: 's', header: 'Saldo', className: 'text-right', cell: (r) => <b>{formatQty(r.qty_after)}</b> },
                  ...(seeCost ? [{ key: 'k', header: 'Costo', className: 'text-right', cell: (r: Mov) => formatMoney(r.unit_cost, money), hideOnCard: true }] : []),
                ]} />
              {(movs.data?.length ?? 0) >= limit && <div className="mt-3 text-center"><Button variant="secondary" onClick={() => setLimit(limit + PAGE)}>Cargar más</Button></div>}
            </>
          )}
        </Card>
      )}
    </>
  )
}

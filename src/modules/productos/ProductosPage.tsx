import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { Download, FileUp, PackagePlus, Search } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { assertRpcOk, friendlyError } from '@/lib/errors'
import { formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Input, PageHeader, Pagination, Select, Spinner, StatusBadge, useToast } from '@/components/ui'
import { useInventoryValue } from '@/modules/reportes/api'
import { Kpi } from '@/modules/reportes/common'
import { downloadCsv, formatQty, pickWarehouse, searchProducts, useCategories, useWarehouses, warehouseLabel, type ProductRow } from '@/modules/inventario/api'

const PAGE = 25

export default function ProductosPage() {
  const { companyId, can, money, branch } = useActiveCompany()
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const cats = useCategories(companyId)
  const whs = useWarehouses(companyId)
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('activo')
  const [category, setCategory] = useState('')
  const [kind, setKind] = useState('')
  const [wh, setWh] = useState('')
  const [page, setPage] = useState(0)
  const [exporting, setExporting] = useState(false)

  useEffect(() => { const t = setTimeout(() => { setQ(text.trim()); setPage(0) }, 300); return () => clearTimeout(t) }, [text])
  useEffect(() => { if (!wh && whs.data) setWh(pickWarehouse(whs.data, branch?.id)?.id ?? '') }, [whs.data, wh, branch?.id])

  const list = useQuery({
    queryKey: ['products', companyId, q, status, category, kind, wh, page],
    queryFn: () => searchProducts(companyId, q, { warehouse: wh || undefined, status: status || null, category, kind, limit: PAGE, offset: page * PAGE }),
    placeholderData: (prev) => prev,
  })
  const rows = list.data ?? []
  const total = rows[0]?.total_count ?? 0

  const toggle = useMutation({
    mutationFn: async (p: ProductRow) => {
      const { data, error } = await supabase.rpc('set_product_status', { p_product: p.id, p_status: p.status === 'activo' ? 'inactivo' : 'activo' })
      if (error) throw error
      assertRpcOk(data)
    },
    onSuccess: async () => { toast.success('Estado del producto actualizado'); await qc.invalidateQueries({ queryKey: ['products', companyId] }) },
    onError: (e) => toast.error(friendlyError(e)),
  })

  async function exportAll() {
    setExporting(true)
    try {
      const all: ProductRow[] = []
      for (let off = 0; ; off += 200) {
        const chunk = await searchProducts(companyId, q, { warehouse: wh || undefined, status: status || null, category, kind, limit: 200, offset: off })
        all.push(...chunk)
        if (chunk.length < 200) break
      }
      downloadCsv(`productos_${new Date().toISOString().slice(0, 10)}.csv`,
        ['code', 'name', 'barcode', 'category', 'brand', 'unit', 'price1', 'existencia', 'min_stock', 'tipo', 'estado'],
        all.map((p) => [p.code, p.name, p.barcodes.join(' '), p.category_name, p.brand_name, p.unit_code, p.price1, p.quantity, p.min_stock,
          p.is_kit ? 'kit' : p.is_service ? 'servicio' : p.tracks_lots ? 'lotes' : 'normal', p.status]))
      await supabase.rpc('log_client_event', { p_company: companyId, p_action: 'exportacion_productos' })
    } catch (e) { toast.error(friendlyError(e)) } finally { setExporting(false) }
  }

  return (
    <>
      <PageHeader title="Catálogo de productos" subtitle="Busque por nombre, código interno o código de barras"
        actions={<>
          {can('productos.exportar') && <Button variant="secondary" icon={<Download className="size-4" />} loading={exporting} onClick={exportAll}>Exportar</Button>}
          {can('productos.importar') && <Button variant="secondary" icon={<FileUp className="size-4" />} onClick={() => nav('/productos/importar')}>Importar</Button>}
          {can('productos.crear') && <Button icon={<PackagePlus className="size-4" />} onClick={() => nav('/productos/nuevo')}>Nuevo producto</Button>}
        </>} />
      <Card>
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" />
            <Input className="pl-9" placeholder="Buscar…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Buscar productos" autoFocus />
          </div>
          <Select aria-label="Categoría" value={category} onChange={(e) => { setCategory(e.target.value); setPage(0) }}>
            <option value="">Todas las categorías</option>
            {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select aria-label="Tipo" value={kind} onChange={(e) => { setKind(e.target.value); setPage(0) }}>
            <option value="">Todos los tipos</option>
            <option value="normal">Productos normales</option>
            <option value="lotes">Con lote / caducidad</option>
            <option value="kit">Kits</option>
            <option value="servicio">Servicios</option>
          </Select>
          <Select aria-label="Estado" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0) }}>
            <option value="activo">Activos</option>
            <option value="inactivo">Inactivos</option>
            <option value="">Todos</option>
          </Select>
          {(whs.data?.length ?? 0) > 1 && (
            <Select aria-label="Bodega para existencias" value={wh} onChange={(e) => setWh(e.target.value)} className="lg:col-span-2">
              {whs.data?.map((w) => <option key={w.id} value={w.id}>Existencias en: {warehouseLabel(w)}</option>)}
            </Select>
          )}
        </div>
        {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={friendlyError(list.error)} /> : (
          <>
            <DataTable rows={rows} rowKey={(r) => r.id} empty={q ? 'Ningún producto coincide con la búsqueda' : 'Aún no hay productos registrados'}
              onRowClick={(r) => nav(`/productos/${r.id}`)}
              columns={[
                { key: 'code', header: 'Código', cell: (r) => <span className="font-mono text-xs">{r.code}</span> },
                { key: 'bc', header: 'C. barras', cell: (r) => <span className="font-mono text-xs">{r.barcodes[0] ?? '—'}{r.barcodes.length > 1 ? ` +${r.barcodes.length - 1}` : ''}</span>, hideOnCard: true },
                { key: 'name', header: 'Descripción', cell: (r) => (
                  <span className="flex flex-wrap items-center gap-1">
                    {r.name}
                    {r.is_kit && <Badge tone="blue">Kit</Badge>}
                    {r.tracks_lots && <Badge tone="amber">Lote</Badge>}
                    {r.is_service && <Badge>Servicio</Badge>}
                  </span>
                ) },
                { key: 'cat', header: 'Categoría', cell: (r) => r.category_name ?? '—', hideOnCard: true },
                { key: 'unit', header: 'Unidad', cell: (r) => r.unit_code, hideOnCard: true },
                { key: 'price', header: 'Precio', className: 'text-right', cell: (r) => r.price1 == null ? <span className="text-amber-700">Sin precio</span> : formatMoney(r.price1, money) },
                { key: 'qty', header: 'Existencia', className: 'text-right', cell: (r) => r.is_kit || r.is_service ? '—' : (
                  <span className={Number(r.quantity) <= 0 ? 'font-semibold text-red-600' : Number(r.quantity) <= Number(r.min_stock) ? 'font-semibold text-amber-700' : ''}>{formatQty(r.quantity, r.allow_decimals)}</span>
                ) },
                { key: 'st', header: 'Estado', cell: (r) => <StatusBadge status={r.status} /> },
              ]}
              actions={(r) => (
                <div className="flex justify-end gap-1">
                  {can('inventario.ver') && !r.is_kit && !r.is_service && <Link className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100" to={`/inventario/kardex?producto=${r.id}`}>Kárdex</Link>}
                  {can('productos.desactivar') && <Button variant="ghost" onClick={() => toggle.mutate(r)}>{r.status === 'activo' ? 'Desactivar' : 'Activar'}</Button>}
                </div>
              )} />
            <Pagination page={page} pageSize={PAGE} total={Number(total)} onPage={setPage} />
          </>
        )}
      </Card>
      {(can('reportes.inventario') || can('inventario.ver')) && <TotalesInventario companyId={companyId} warehouse={wh} />}
    </>
  )
}

/** Totales del inventario de la bodega elegida, calculados en el servidor (el costo y la ganancia solo con permiso de ver costos). */
function TotalesInventario({ companyId, warehouse }: { companyId: string; warehouse: string }) {
  const { money } = useActiveCompany()
  const q = useInventoryValue(companyId, warehouse)
  const t = q.data?.totals
  if (!t) return q.error ? <div className="mt-4"><ErrorBox error={friendlyError(q.error)} /></div> : null
  const costo = Number(t.cost_value ?? 0)
  const venta = Number(t.retail_value)
  const costs = !!q.data?.show_costs
  return (
    <section aria-label="Totales del inventario" className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
      <Kpi label="Productos con existencia" value={String(t.products)} hint={`${formatQty(t.units)} unidades`} />
      {costs && <Kpi label="Costo del inventario" value={formatMoney(costo, money)} hint="Existencia × costo promedio" />}
      <Kpi label="Ventas esperadas" value={formatMoney(venta, money)} hint="Existencia × precio de venta (Público)" />
      {costs && <Kpi label="Ganancia esperada" value={formatMoney(venta - costo, money)} tone={venta - costo < 0 ? 'text-red-700' : 'text-emerald-700'}
        hint={venta > 0 ? `${((venta - costo) / venta * 100).toFixed(1)} % de las ventas esperadas` : undefined} />}
    </section>
  )
}

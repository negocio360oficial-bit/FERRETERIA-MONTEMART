import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Download, Search } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatMoney } from '@/lib/money'
import { Button, Card, cx, DataTable, ErrorBox, Input, PageHeader, Pagination, Select, Spinner, useToast } from '@/components/ui'
import { downloadCsv, formatQty, pickWarehouse, useCategories, useWarehouses, warehouseLabel } from './api'

type Row = { product_id: string; code: string; name: string; category_name: string | null; unit_code: string; quantity: number; min_stock: number; max_stock: number | null; tracks_lots: boolean; avg_cost: number | null; stock_value: number | null; total_count: number }
const PAGE = 50
const FILTERS: Array<[string, string]> = [['todos', 'Todos'], ['bajo', 'Inventario bajo'], ['agotado', 'Agotados'], ['sobre', 'Sobre el máximo']]

async function fetchReport(companyId: string, wh: string, q: string, filter: string, category: string, limit: number, offset: number) {
  const { data, error } = await supabase.rpc('stock_report', { p_company: companyId, p_warehouse: wh, p_query: q || null, p_filter: filter, p_category: category || null, p_limit: limit, p_offset: offset })
  if (error) throw error
  return (data ?? []) as Row[]
}

export default function ExistenciasPage() {
  const { companyId, branch, money } = useActiveCompany()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const filter = FILTERS.find(([f]) => f === params.get('f'))?.[0] ?? 'todos'
  const whs = useWarehouses(companyId)
  const cats = useCategories(companyId)
  const [wh, setWh] = useState('')
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(0)
  const [exporting, setExporting] = useState(false)

  useEffect(() => { if (!wh && whs.data) setWh(pickWarehouse(whs.data, branch?.id)?.id ?? '') }, [whs.data, wh, branch?.id])
  useEffect(() => { const t = setTimeout(() => { setQ(text.trim()); setPage(0) }, 300); return () => clearTimeout(t) }, [text])

  const rep = useQuery({
    queryKey: ['stock_report', companyId, wh, q, filter, category, page],
    enabled: !!wh,
    queryFn: () => fetchReport(companyId, wh, q, filter, category, PAGE, page * PAGE),
    placeholderData: (p) => p,
  })
  const rows = rep.data ?? []
  const seeCost = rows[0]?.avg_cost != null

  async function exportCsv() {
    setExporting(true)
    try {
      const all: Row[] = []
      for (let off = 0; ; off += 500) {
        const chunk = await fetchReport(companyId, wh, q, filter, category, 500, off)
        all.push(...chunk)
        if (chunk.length < 500) break
      }
      const w = whs.data?.find((x) => x.id === wh)
      downloadCsv(`existencias_${w?.code ?? 'bodega'}_${new Date().toISOString().slice(0, 10)}.csv`,
        ['codigo', 'producto', 'categoria', 'unidad', 'existencia', 'minimo', 'maximo', ...(seeCost ? ['costo_promedio', 'valor'] : [])],
        all.map((r) => [r.code, r.name, r.category_name, r.unit_code, r.quantity, r.min_stock, r.max_stock, ...(seeCost ? [r.avg_cost, r.stock_value] : [])]))
    } catch (e) { toast.error(friendlyError(e)) } finally { setExporting(false) }
  }

  return (
    <>
      <PageHeader title="Existencias" subtitle="Inventario por bodega, calculado desde los movimientos"
        actions={<Button variant="secondary" icon={<Download className="size-4" />} loading={exporting} disabled={!wh} onClick={exportCsv}>Exportar</Button>} />
      <Card>
        <div className="mb-3 flex flex-wrap gap-1">
          {FILTERS.map(([f, label]) => (
            <button key={f} onClick={() => { setParams(f === 'todos' ? {} : { f }); setPage(0) }}
              className={cx('rounded-full border px-3 py-1 text-sm', f === filter ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50')}>{label}</button>
          ))}
        </div>
        <div className="mb-3 grid gap-2 sm:grid-cols-3">
          <Select aria-label="Bodega" value={wh} onChange={(e) => { setWh(e.target.value); setPage(0) }}>
            {whs.data?.filter((w) => w.status === 'activo').map((w) => <option key={w.id} value={w.id}>{warehouseLabel(w)}</option>)}
          </Select>
          <Select aria-label="Categoría" value={category} onChange={(e) => { setCategory(e.target.value); setPage(0) }}>
            <option value="">Todas las categorías</option>
            {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" />
            <Input className="pl-9" placeholder="Buscar producto…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Buscar" />
          </div>
        </div>
        {!wh ? <p className="text-sm text-slate-500">No tiene bodegas disponibles.</p> : rep.isLoading ? <Spinner /> : rep.error ? <ErrorBox error={friendlyError(rep.error)} /> : (
          <>
            <DataTable rows={rows} rowKey={(r) => r.product_id} empty="Sin productos en este filtro"
              columns={[
                { key: 'c', header: 'Código', cell: (r) => <span className="font-mono text-xs">{r.code}</span> },
                { key: 'n', header: 'Producto', cell: (r) => r.name },
                { key: 'cat', header: 'Categoría', cell: (r) => r.category_name ?? '—', hideOnCard: true },
                { key: 'q', header: 'Existencia', className: 'text-right', cell: (r) => (
                  <span className={Number(r.quantity) <= 0 ? 'font-semibold text-red-600' : Number(r.quantity) <= Number(r.min_stock) ? 'font-semibold text-amber-700' : ''}>{formatQty(r.quantity)} {r.unit_code}</span>
                ) },
                { key: 'min', header: 'Mín / Máx', className: 'text-right', cell: (r) => `${formatQty(r.min_stock)} / ${r.max_stock == null ? '—' : formatQty(r.max_stock)}`, hideOnCard: true },
                ...(seeCost ? [
                  { key: 'k', header: 'Costo prom.', className: 'text-right', cell: (r: Row) => formatMoney(r.avg_cost, money), hideOnCard: true },
                  { key: 'v', header: 'Valor', className: 'text-right', cell: (r: Row) => formatMoney(r.stock_value, money) },
                ] : []),
                { key: 'x', header: '', className: 'text-right', cell: (r) => <Link onClick={(e) => e.stopPropagation()} className="text-sm text-blue-700 hover:underline" to={`/inventario/kardex?producto=${r.product_id}&bodega=${wh}`}>Kárdex</Link> },
              ]} />
            <Pagination page={page} pageSize={PAGE} total={Number(rows[0]?.total_count ?? 0)} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  )
}

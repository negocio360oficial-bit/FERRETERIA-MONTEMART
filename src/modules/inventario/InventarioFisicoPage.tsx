import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ClipboardCheck, Plus, Save } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { assertRpcOk, friendlyError } from '@/lib/errors'
import { formatDateTime } from '@/lib/money'
import { Badge, Button, Card, cx, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, useConfirm, useToast } from '@/components/ui'
import { formatQty, pickWarehouse, useCategories, useWarehouses, warehouseLabel } from './api'

type Session = { id: string; number: string; status: string; created_at: string; closed_at: string | null; warehouse_id: string; notes: string | null; adjustment_document_id: string | null }
type Item = { product_id: string; system_qty: number; counted_qty: number | null; products: { code: string; name: string; product_units: { code: string; allow_decimals: boolean } | null } | null }
const TONE: Record<string, 'blue' | 'green' | 'slate'> = { abierto: 'blue', aplicado: 'green', cancelado: 'slate' }

export default function InventarioFisicoPage() {
  const { id } = useParams()
  return id ? <SessionDetail id={id} /> : <SessionList />
}

function SessionList() {
  const { companyId, can, branch, timezone } = useActiveCompany()
  const nav = useNavigate()
  const whs = useWarehouses(companyId)
  const cats = useCategories(companyId)
  const [open, setOpen] = useState(false)
  const [wh, setWh] = useState('')
  const [cat, setCat] = useState('')
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { if (!wh && whs.data) setWh(pickWarehouse(whs.data, branch?.id)?.id ?? '') }, [whs.data, wh, branch?.id])

  const list = useQuery({
    queryKey: ['inv_sessions', companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from('inventory_sessions').select('id,number,status,created_at,closed_at,warehouse_id,notes,adjustment_document_id')
        .eq('company_id', companyId).order('created_at', { ascending: false }).limit(100)
      if (error) throw error
      return data as Session[]
    },
  })
  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('create_inventory_session', { p_company: companyId, p_warehouse: wh, p_category_ids: cat ? [cat] : null, p_product_ids: null, p_notes: notes || null })
      if (error) throw error
      return assertRpcOk(data)
    },
    onSuccess: (r) => nav(`/inventario/fisico/${r.id as string}`),
    onError: (e) => setErr(friendlyError(e)),
  })
  const whName = (wid: string) => { const w = whs.data?.find((x) => x.id === wid); return w ? warehouseLabel(w) : '—' }

  return (
    <>
      <PageHeader title="Inventario físico" subtitle="Conteo de existencias y ajuste autorizado de diferencias"
        actions={can('inventario.fisico') && <Button icon={<Plus className="size-4" />} onClick={() => { setErr(null); setOpen(true) }}>Nuevo inventario</Button>} />
      <Card title="Historial de inventarios">
        {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={friendlyError(list.error)} /> : (
          <DataTable rows={list.data ?? []} rowKey={(r) => r.id} empty="Aún no hay inventarios físicos" onRowClick={(r) => nav(`/inventario/fisico/${r.id}`)}
            columns={[
              { key: 'n', header: 'Número', cell: (r) => <span className="font-mono">{r.number}</span> },
              { key: 'w', header: 'Bodega', cell: (r) => whName(r.warehouse_id) },
              { key: 'f', header: 'Inicio', cell: (r) => formatDateTime(r.created_at, timezone) },
              { key: 'c', header: 'Cierre', cell: (r) => formatDateTime(r.closed_at, timezone), hideOnCard: true },
              { key: 's', header: 'Estado', cell: (r) => <Badge tone={TONE[r.status]}>{r.status}</Badge> },
            ]} />
        )}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Nuevo inventario físico"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancelar</Button><Button loading={create.isPending} onClick={() => { setErr(null); create.mutate() }}>Iniciar conteo</Button></>}>
        <div className="flex flex-col gap-3">
          <Field label="Bodega">{(i) => <Select id={i} value={wh} onChange={(e) => setWh(e.target.value)}>{whs.data?.filter((w) => w.status === 'activo').map((w) => <option key={w.id} value={w.id}>{warehouseLabel(w)}</option>)}</Select>}</Field>
          <Field label="Alcance" hint="Se toma la existencia del sistema en este momento como referencia">{(i) => (
            <Select id={i} value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">Todos los productos</option>
              {cats.data?.filter((c) => c.status === 'activo').map((c) => <option key={c.id} value={c.id}>Solo categoría: {c.name}</option>)}
            </Select>
          )}</Field>
          <Field label="Comentario">{(i) => <Textarea id={i} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
          <ErrorBox error={err} />
        </div>
      </Modal>
    </>
  )
}

function SessionDetail({ id }: { id: string }) {
  const { companyId, can, timezone } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [filter, setFilter] = useState<'todos' | 'pendientes' | 'diferencias'>('todos')
  const [q, setQ] = useState('')
  const [err, setErr] = useState<string | null>(null)

  const data = useQuery({
    queryKey: ['inv_session', id],
    queryFn: async () => {
      const [s, it] = await Promise.all([
        supabase.from('inventory_sessions').select('id,number,status,created_at,closed_at,warehouse_id,notes,adjustment_document_id').eq('id', id).single(),
        supabase.from('inventory_session_items').select('product_id,system_qty,counted_qty,products(code,name,product_units(code,allow_decimals))').eq('session_id', id),
      ])
      if (s.error) throw s.error
      if (it.error) throw it.error
      const items = (it.data as unknown as Item[]).sort((a, b) => (a.products?.name ?? '').localeCompare(b.products?.name ?? ''))
      return { s: s.data as Session, items }
    },
  })
  const s = data.data?.s
  const items = useMemo(() => data.data?.items ?? [], [data.data])
  const openSession = s?.status === 'abierto'
  const val = (it: Item) => (counts[it.product_id] ?? (it.counted_qty == null ? '' : String(Number(it.counted_qty))))
  const diff = (it: Item) => { const v = val(it); return v === '' ? null : Number(v.replace(',', '.')) - Number(it.system_qty) }

  const shown = items.filter((it) => {
    const t = q.trim().toLowerCase()
    if (t && !`${it.products?.code} ${it.products?.name}`.toLowerCase().includes(t)) return false
    if (filter === 'pendientes') return val(it) === ''
    if (filter === 'diferencias') { const d = diff(it); return d != null && d !== 0 }
    return true
  })
  const counted = items.filter((it) => val(it) !== '').length
  const dirty = Object.keys(counts).length > 0

  async function saveCounts() {
    const payload = Object.entries(counts).map(([product_id, v]) => ({ product_id, counted_qty: v.trim() === '' ? null : Number(v.replace(',', '.')) }))
    for (const p of payload) {
      const it = items.find((x) => x.product_id === p.product_id)
      if (p.counted_qty != null && (Number.isNaN(p.counted_qty) || p.counted_qty < 0)) throw new Error(`Cantidad no válida en ${it?.products?.code}`)
      if (p.counted_qty != null && !it?.products?.product_units?.allow_decimals && !Number.isInteger(p.counted_qty)) throw new Error(`${it?.products?.code} solo admite cantidades enteras`)
    }
    const { data: r, error } = await supabase.rpc('save_inventory_counts', { p_session: id, p_counts: payload })
    if (error) throw error
    assertRpcOk(r)
    setCounts({})
    await qc.invalidateQueries({ queryKey: ['inv_session', id] })
  }

  const save = useMutation({ mutationFn: saveCounts, onSuccess: () => toast.success('Conteo guardado'), onError: (e) => setErr(friendlyError(e)) })
  const apply = useMutation({
    mutationFn: async () => {
      if (dirty) await saveCounts()
      const { data: r, error } = await supabase.rpc('apply_inventory_session', { p_session: id })
      if (error) throw error
      return assertRpcOk(r)
    },
    onSuccess: async (r) => {
      toast.success(r.adjustment_number ? `Inventario aplicado. Ajuste ${r.adjustment_number as string}` : 'Inventario aplicado sin diferencias')
      await qc.invalidateQueries({ queryKey: ['inv_session', id] })
      await qc.invalidateQueries({ queryKey: ['inv_sessions', companyId] })
    },
    onError: (e) => setErr(friendlyError(e)),
  })
  const cancel = useMutation({
    mutationFn: async () => {
      const { data: r, error } = await supabase.rpc('cancel_inventory_session', { p_session: id })
      if (error) throw error
      assertRpcOk(r)
    },
    onSuccess: async () => { toast.success('Inventario cancelado'); await qc.invalidateQueries({ queryKey: ['inv_session', id] }) },
    onError: (e) => setErr(friendlyError(e)),
  })

  if (data.isLoading) return <Spinner />
  if (data.error || !s) return <ErrorBox error={friendlyError(data.error)} />
  const diffs = items.filter((it) => { const d = diff(it); return d != null && d !== 0 }).length

  return (
    <>
      <PageHeader title={`Inventario físico ${s.number}`} subtitle={`Iniciado ${formatDateTime(s.created_at, timezone)} · ${counted} de ${items.length} contados · ${diffs} con diferencia`}
        actions={<>
          <Link to="/inventario/fisico" className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100"><ArrowLeft className="size-4" /> Historial</Link>
          {openSession && can('inventario.fisico') && <Button variant="secondary" icon={<Save className="size-4" />} disabled={!dirty} loading={save.isPending} onClick={() => { setErr(null); save.mutate() }}>Guardar conteo</Button>}
          {openSession && can('inventario.autorizar_ajustes') && <Button icon={<ClipboardCheck className="size-4" />} loading={apply.isPending}
            onClick={async () => { setErr(null); if (await confirm({ title: 'Aplicar inventario', message: `Se ajustarán ${diffs} producto(s) a la cantidad contada. Los productos sin conteo no se modifican. ¿Continuar?`, confirmText: 'Aplicar ajuste' })) apply.mutate() }}>Aplicar ajuste</Button>}
        </>} />
      <ErrorBox error={err} />
      {!openSession && <p className="mb-3 text-sm"><Badge tone={TONE[s.status]}>{s.status}</Badge> {s.adjustment_document_id && <Link className="ml-2 text-blue-700 hover:underline" to={`/inventario/documentos?doc=${s.adjustment_document_id}`}>Ver documento de ajuste</Link>}</p>}
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {(['todos', 'pendientes', 'diferencias'] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={cx('rounded-full border px-3 py-1 text-sm capitalize', f === filter ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-300 bg-white')}>{f}</button>
          ))}
          <Input className="ml-auto max-w-xs" placeholder="Filtrar producto…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filtrar" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="bg-blue-700 text-left text-xs uppercase text-white">
              <tr><th className="px-2 py-2">Producto</th><th className="px-2 py-2 text-right">Sistema</th><th className="px-2 py-2">Contado</th><th className="px-2 py-2 text-right">Diferencia</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((it) => {
                const d = diff(it)
                return (
                  <tr key={it.product_id}>
                    <td className="px-2 py-1.5"><span className="font-mono text-xs text-slate-500">{it.products?.code}</span> {it.products?.name} <span className="text-xs text-slate-500">({it.products?.product_units?.code})</span></td>
                    <td className="px-2 py-1.5 text-right">{formatQty(it.system_qty)}</td>
                    <td className="px-2 py-1.5">
                      {openSession && can('inventario.fisico')
                        ? <Input aria-label={`Contado ${it.products?.code}`} className="w-28" inputMode="decimal" value={val(it)} onChange={(e) => setCounts({ ...counts, [it.product_id]: e.target.value })} />
                        : val(it) || '—'}
                    </td>
                    <td className={cx('px-2 py-1.5 text-right font-semibold', d == null ? 'text-slate-400' : d > 0 ? 'text-emerald-700' : d < 0 ? 'text-red-600' : 'text-slate-500')}>{d == null ? 'Pendiente' : `${d > 0 ? '+' : ''}${formatQty(d)}`}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {openSession && can('inventario.fisico') && (
          <div className="mt-4 flex justify-end border-t border-slate-100 pt-3">
            <Button variant="ghost" className="text-red-600" loading={cancel.isPending}
              onClick={async () => { if (await confirm({ title: 'Cancelar inventario', message: 'Se descartará este conteo sin modificar existencias.', confirmText: 'Cancelar inventario', danger: true })) cancel.mutate() }}>Cancelar este inventario</Button>
          </div>
        )}
      </Card>
    </>
  )
}

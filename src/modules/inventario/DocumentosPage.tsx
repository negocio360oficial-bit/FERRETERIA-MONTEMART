import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Printer, SlidersHorizontal } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { assertRpcOk, friendlyError } from '@/lib/errors'
import { formatDateTime, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, Textarea, useToast } from '@/components/ui'
import { DOC_TYPES, formatQty, REASON_LABEL, useWarehouses, warehouseLabel, type DocType } from './api'

type Doc = {
  id: string; number: string; doc_type: DocType; reason: string; notes: string | null; status: string; created_at: string
  warehouse_id: string; target_warehouse_id: string | null; void_reason: string | null; voided_at: string | null
  suppliers: { trade_name: string } | null
}
type Item = { id: string; quantity: number; unit_cost: number | null; lot_number: string | null; exp_date: string | null; products: { code: string; name: string } | null }
const PAGE = 25
const ICONS = { entrada: ArrowDownToLine, salida: ArrowUpFromLine, ajuste: SlidersHorizontal, traslado: ArrowLeftRight }

export default function DocumentosPage() {
  const { companyId, can, money, timezone, company } = useActiveCompany()
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const whs = useWarehouses(companyId)
  const [type, setType] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(0)
  const [voidReason, setVoidReason] = useState('')
  const [voidErr, setVoidErr] = useState<string | null>(null)
  const openId = params.get('doc')
  const whName = (id: string | null) => { const w = whs.data?.find((x) => x.id === id); return w ? warehouseLabel(w) : '—' }

  const list = useQuery({
    queryKey: ['inv_docs', companyId, type, from, to, page],
    queryFn: async () => {
      let qb = supabase.from('inventory_documents').select('id,number,doc_type,reason,notes,status,created_at,warehouse_id,target_warehouse_id,void_reason,voided_at,suppliers(trade_name)', { count: 'exact' })
        .eq('company_id', companyId).order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1)
      if (type) qb = qb.eq('doc_type', type)
      if (from) qb = qb.gte('created_at', `${from}T00:00:00-06:00`)
      if (to) qb = qb.lte('created_at', `${to}T23:59:59-06:00`)
      const { data, error, count } = await qb
      if (error) throw error
      return { rows: data as unknown as Doc[], count: count ?? 0 }
    },
    placeholderData: (p) => p,
  })

  const detail = useQuery({
    queryKey: ['inv_doc', openId],
    enabled: !!openId,
    queryFn: async () => {
      const [d, it] = await Promise.all([
        supabase.from('inventory_documents').select('id,number,doc_type,reason,notes,status,created_at,warehouse_id,target_warehouse_id,void_reason,voided_at,suppliers(trade_name)').eq('id', openId!).single(),
        supabase.from('inventory_document_items').select('id,quantity,unit_cost,lot_number,exp_date,products(code,name)').eq('document_id', openId!),
      ])
      if (d.error) throw d.error
      if (it.error) throw it.error
      return { doc: d.data as unknown as Doc, items: it.data as unknown as Item[] }
    },
  })

  const voidDoc = useMutation({
    mutationFn: async () => {
      if (voidReason.trim().length < 5) throw new Error('Escriba el motivo de la anulación (mínimo 5 caracteres)')
      const { data, error } = await supabase.rpc('void_inventory_document', { p_document: openId, p_reason: voidReason.trim() })
      if (error) throw error
      assertRpcOk(data)
    },
    onSuccess: async () => {
      toast.success('Documento anulado; existencias revertidas')
      setVoidReason('')
      await qc.invalidateQueries({ queryKey: ['inv_docs', companyId] })
      await qc.invalidateQueries({ queryKey: ['inv_doc', openId] })
      await qc.invalidateQueries({ queryKey: ['products', companyId] })
    },
    onError: (e) => setVoidErr(friendlyError(e)),
  })

  const d = detail.data
  const close = () => { setParams({}); setVoidErr(null); setVoidReason('') }

  return (
    <>
      <PageHeader title="Historial de entradas y salidas" subtitle="Documentos de inventario aplicados y anulados"
        actions={<div className="flex flex-wrap gap-2">
          {(Object.keys(DOC_TYPES) as DocType[]).filter((t) => can(DOC_TYPES[t].perm)).map((t) => {
            const Icon = ICONS[t]
            return <Button key={t} variant="secondary" icon={<Icon className="size-4" />} onClick={() => nav(`/inventario/nuevo/${t}`)}>{DOC_TYPES[t].short}</Button>
          })}
        </div>} />
      <Card>
        <div className="mb-3 grid gap-2 sm:grid-cols-3">
          <Select aria-label="Tipo" value={type} onChange={(e) => { setType(e.target.value); setPage(0) }}>
            <option value="">Todos los tipos</option>
            {(Object.keys(DOC_TYPES) as DocType[]).map((t) => <option key={t} value={t}>{DOC_TYPES[t].short}</option>)}
          </Select>
          <Input aria-label="Desde" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0) }} />
          <Input aria-label="Hasta" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(0) }} />
        </div>
        {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={friendlyError(list.error)} /> : (
          <>
            <DataTable rows={list.data?.rows ?? []} rowKey={(r) => r.id} empty="Sin documentos de inventario"
              onRowClick={(r) => setParams({ doc: r.id })}
              columns={[
                { key: 'n', header: 'Número', cell: (r) => <span className="font-mono">{r.number}</span> },
                { key: 't', header: 'Tipo', cell: (r) => DOC_TYPES[r.doc_type].short },
                { key: 'f', header: 'Fecha', cell: (r) => formatDateTime(r.created_at, timezone) },
                { key: 'w', header: 'Bodega', cell: (r) => r.doc_type === 'traslado' ? `${whName(r.warehouse_id)} → ${whName(r.target_warehouse_id)}` : whName(r.warehouse_id), hideOnCard: true },
                { key: 'm', header: 'Motivo', cell: (r) => REASON_LABEL[r.reason] ?? r.reason },
                { key: 's', header: 'Estado', cell: (r) => <Badge tone={r.status === 'anulado' ? 'red' : 'green'}>{r.status}</Badge> },
              ]} />
            <Pagination page={page} pageSize={PAGE} total={list.data?.count ?? 0} onPage={setPage} />
          </>
        )}
      </Card>

      <Modal open={!!openId} onClose={close} title={d ? `${DOC_TYPES[d.doc.doc_type].label} ${d.doc.number}` : 'Documento'} size="xl"
        footer={d && <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.print()}>Imprimir</Button>}>
        {detail.isLoading ? <Spinner /> : detail.error ? <ErrorBox error={friendlyError(detail.error)} /> : d && (
          <div className="flex flex-col gap-3 text-sm">
            <div className="hidden print:block"><b>{company.company_name}</b></div>
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
              <div><dt className="inline text-slate-500">Fecha: </dt><dd className="inline">{formatDateTime(d.doc.created_at, timezone)}</dd></div>
              <div><dt className="inline text-slate-500">Estado: </dt><dd className="inline"><Badge tone={d.doc.status === 'anulado' ? 'red' : 'green'}>{d.doc.status}</Badge></dd></div>
              <div><dt className="inline text-slate-500">Bodega: </dt><dd className="inline">{whName(d.doc.warehouse_id)}{d.doc.target_warehouse_id && ` → ${whName(d.doc.target_warehouse_id)}`}</dd></div>
              <div><dt className="inline text-slate-500">Motivo: </dt><dd className="inline">{REASON_LABEL[d.doc.reason] ?? d.doc.reason}</dd></div>
              {d.doc.suppliers && <div><dt className="inline text-slate-500">Proveedor: </dt><dd className="inline">{d.doc.suppliers.trade_name}</dd></div>}
              {d.doc.notes && <div className="sm:col-span-2"><dt className="inline text-slate-500">Comentario: </dt><dd className="inline">{d.doc.notes}</dd></div>}
              {d.doc.status === 'anulado' && <div className="sm:col-span-2 text-red-700">Anulado el {formatDateTime(d.doc.voided_at, timezone)}: {d.doc.void_reason}</div>}
            </dl>
            <DataTable rows={d.items} rowKey={(r) => r.id} columns={[
              { key: 'c', header: 'Código', cell: (r) => <span className="font-mono text-xs">{r.products?.code}</span> },
              { key: 'n', header: 'Producto', cell: (r) => r.products?.name },
              { key: 'q', header: 'Cantidad', className: 'text-right', cell: (r) => formatQty(r.quantity) },
              { key: 'l', header: 'Lote', cell: (r) => r.lot_number ? `${r.lot_number}${r.exp_date ? ` (vence ${r.exp_date})` : ''}` : '—' },
              ...(can('productos.ver_costos') && d.doc.doc_type === 'entrada'
                ? [{ key: 'k', header: 'Costo', className: 'text-right', cell: (r: Item) => (r.unit_cost == null ? '—' : formatMoney(r.unit_cost, money)) }] : []),
            ]} />
            {d.doc.status === 'aplicado' && can('inventario.autorizar_ajustes') && (
              <div className="no-print mt-2 rounded-lg border border-red-200 bg-red-50 p-3">
                <p className="mb-2 font-medium text-red-800">Anular documento</p>
                <p className="mb-2 text-xs text-red-700">Se generarán movimientos inversos. Si ya no hay existencia suficiente, el servidor rechazará la anulación.</p>
                <Field label="Motivo de la anulación">{(i) => <Textarea id={i} rows={2} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} />}</Field>
                <div className="mt-2 flex justify-end"><Button variant="danger" loading={voidDoc.isPending} onClick={() => { setVoidErr(null); voidDoc.mutate() }}>Anular</Button></div>
                <ErrorBox error={voidErr} />
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  )
}

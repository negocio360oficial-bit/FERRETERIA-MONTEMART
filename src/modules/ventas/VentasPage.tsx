import { useState } from 'react'
import { newUuid } from '@/lib/uuid'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Ban, Printer, RotateCcw, Search } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatDateTime, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Spinner, Toggle, useToast } from '@/components/ui'
import { formatQty } from '@/modules/inventario/api'
import { rpc } from '@/modules/pos/api'
import { printSale } from '@/modules/pos/ticket'

type Sale = { id: string; number: string; doc_type: string; status: string; customer_name: string; total: number; created_at: string; session_id: string }
type Item = { id: string; line_no: number; code: string; description: string; quantity: number; returned_qty: number; unit_price: number; line_total: number; unit_code: string }

/** Catálogo de ventas: detalle, reimpresión, anulación y devoluciones. */
export default function VentasPage() {
  const { companyId, branch, money, timezone } = useActiveCompany()
  const [params] = useSearchParams()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const list = useQuery({
    queryKey: ['sales', companyId, branch?.id, q],
    queryFn: async () => {
      let r = supabase.from('sales').select('id,number,doc_type,status,customer_name,total,created_at,session_id').eq('company_id', companyId).order('created_at', { ascending: false }).limit(100)
      if (branch) r = r.eq('branch_id', branch.id)
      if (q) r = r.or(`number.ilike.%${q.replace(/[%,()]/g, '')}%,customer_name.ilike.%${q.replace(/[%,()]/g, '')}%`)
      const { data, error } = await r
      if (error) throw error
      return data as Sale[]
    },
  })
  return (
    <>
      <PageHeader title={params.get('devolver') ? 'Devoluciones' : 'Catálogo de ventas'} subtitle={params.get('devolver') ? 'Busque la venta por número de ticket y abra el detalle para devolver' : branch?.name} />
      <Card>
        <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); setQ(text.trim()) }}>
          <Input autoFocus placeholder="Número de ticket o cliente…" value={text} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" icon={<Search className="size-4" />}>Buscar</Button>
        </form>
        {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={friendlyError(list.error)} /> : (
          <DataTable rows={list.data ?? []} rowKey={(s) => s.id} onRowClick={(s) => setOpen(s.id)} columns={[
            { key: 'n', header: 'Número', cell: (s) => <span className="font-mono">{s.number}</span> },
            { key: 'f', header: 'Fecha', cell: (s) => formatDateTime(s.created_at, timezone) },
            { key: 'c', header: 'Cliente', cell: (s) => s.customer_name },
            { key: 't', header: 'Total', cell: (s) => formatMoney(s.total, money) },
            { key: 's', header: 'Estado', cell: (s) => <Badge tone={s.status === 'anulada' ? 'red' : 'green'}>{s.status}</Badge> },
          ]} />
        )}
      </Card>
      {open && <SaleDetail id={open} onClose={() => { setOpen(null); void list.refetch() }} />}
    </>
  )
}

export function SaleDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { money, timezone, can } = useActiveCompany()
  const toast = useToast()
  const qc = useQueryClient()
  const [mode, setMode] = useState<'ver' | 'anular' | 'devolver'>('ver')
  const [reason, setReason] = useState('')
  const [qty, setQty] = useState<Record<string, string>>({})
  const [restock, setRestock] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [reqId] = useState(() => newUuid())
  const d = useQuery({
    queryKey: ['sale', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('sales').select('*, sale_items(*), sale_payments(amount,reference,payment_methods(name)), sale_returns(number,refund_amount,created_at,reason)').eq('id', id).single()
      if (error) throw error
      return data
    },
  })
  async function doVoid() {
    setBusy(true); setErr(null)
    try { await rpc('void_sale', { p_sale: id, p_reason: reason }); toast.success('Venta anulada'); await qc.invalidateQueries({ queryKey: ['open_sessions'] }); onClose() }
    catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }
  async function doReturn() {
    const lines = Object.entries(qty).map(([k, v]) => ({ sale_item_id: k, quantity: Number(v.replace(',', '.')) })).filter((l) => l.quantity > 0)
    if (!lines.length) return setErr('Indique las cantidades a devolver')
    setBusy(true); setErr(null)
    try {
      const r = await rpc<{ number: string; refund: number }>('create_sale_return', { p_ret: { sale_id: id, reason, restock, lines, client_request_id: reqId } })
      toast.success(`Devolución ${r.number}: entregue ${formatMoney(r.refund, money)} al cliente`)
      onClose()
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }
  const s = d.data
  const items = ((s?.sale_items ?? []) as Item[]).sort((a, b) => a.line_no - b.line_no)
  return (
    <Modal open size="xl" title={s ? `${s.doc_type === 'factura' ? 'Factura' : 'Ticket'} ${s.number}` : 'Venta'} onClose={onClose}
      footer={s && <>
        {mode === 'ver' && can('ventas.reimprimir') && <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => printSale(id, money, { copy: true }).catch((e) => toast.error(friendlyError(e)))}>Reimprimir</Button>}
        {mode === 'ver' && s.status === 'completada' && can('devoluciones.crear') && <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => setMode('devolver')}>Devolución</Button>}
        {mode === 'ver' && s.status === 'completada' && can('ventas.anular') && <Button variant="danger" icon={<Ban className="size-4" />} onClick={() => setMode('anular')}>Anular</Button>}
        {mode === 'anular' && <><Button variant="secondary" onClick={() => setMode('ver')}>Volver</Button><Button variant="danger" loading={busy} onClick={() => void doVoid()}>Confirmar anulación</Button></>}
        {mode === 'devolver' && <><Button variant="secondary" onClick={() => setMode('ver')}>Volver</Button><Button loading={busy} onClick={() => void doReturn()}>Registrar devolución</Button></>}
      </>}>
      {d.isLoading ? <Spinner /> : d.error ? <ErrorBox error={friendlyError(d.error)} /> : s && (
        <div className="text-sm">
          <ErrorBox error={err} />
          <p>{formatDateTime(s.created_at, timezone)} · Cliente: <b>{s.customer_name}</b> · <Badge tone={s.status === 'anulada' ? 'red' : 'green'}>{s.status}</Badge></p>
          {s.void_reason && <p className="text-red-700">Motivo de anulación: {s.void_reason}</p>}
          <table className="mt-3 w-full">
            <thead className="text-left text-xs text-slate-500"><tr><th>Código</th><th>Descripción</th><th className="text-right">Cant.</th><th className="text-right">Precio</th><th className="text-right">Importe</th>{mode === 'devolver' && <th className="text-right">Devolver</th>}</tr></thead>
            <tbody>{items.map((i) => (
              <tr key={i.id} className="border-t border-slate-100">
                <td className="font-mono text-xs">{i.code}</td><td>{i.description}{Number(i.returned_qty) > 0 && <span className="ml-1 text-xs text-amber-700">(devuelto {formatQty(i.returned_qty)})</span>}</td>
                <td className="text-right">{formatQty(i.quantity)}</td><td className="text-right">{formatMoney(i.unit_price, money)}</td><td className="text-right">{formatMoney(i.line_total, money)}</td>
                {mode === 'devolver' && <td className="w-24 text-right"><Input inputMode="decimal" placeholder={`máx ${formatQty(Number(i.quantity) - Number(i.returned_qty))}`} value={qty[i.id] ?? ''} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} /></td>}
              </tr>))}</tbody>
          </table>
          <div className="mt-3 flex flex-col items-end gap-0.5">
            <span>Subtotal {formatMoney(s.subtotal, money)} · Descuento {formatMoney(s.discount_total, money)} · IVA {formatMoney(s.tax_total, money)}</span>
            <b className="text-lg">Total {formatMoney(s.total, money)}</b>
            {(s.sale_payments as Array<{ amount: number; reference: string | null; payment_methods: { name: string } | null }>).map((p, k) => <span key={k}>{p.payment_methods?.name} {formatMoney(p.amount, money)}{p.reference ? ` (${p.reference})` : ''}</span>)}
            <span>Cambio {formatMoney(s.change_amount, money)}</span>
          </div>
          {(s.sale_returns as Array<{ number: string; refund_amount: number; reason: string }>).length > 0 && (
            <div className="mt-3"><b>Devoluciones</b>{(s.sale_returns as Array<{ number: string; refund_amount: number; reason: string }>).map((r) => <p key={r.number}>{r.number}: {formatMoney(r.refund_amount, money)} · {r.reason}</p>)}</div>
          )}
          {mode !== 'ver' && (
            <div className="mt-4 flex flex-col gap-2 border-t border-slate-200 pt-3">
              <Field label={mode === 'anular' ? 'Motivo de la anulación (solo mientras el turno siga abierto)' : 'Motivo de la devolución'}>{(fid) => <Input id={fid} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
              {mode === 'devolver' && <Toggle label="Regresar la mercancía al inventario" checked={restock} onChange={setRestock} />}
              {mode === 'devolver' && <p className="text-xs text-slate-500">El reembolso sale en efectivo de su turno abierto.</p>}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

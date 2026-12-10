import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Ban, PackageCheck, Plus } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatDate, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Modal, PageHeader, Select, Spinner, Textarea, useToast } from '@/components/ui'
import { rpc } from '@/modules/pos/api'
import { formatQty } from '@/modules/inventario/api'
import { loadPurchaseOrder, PO_STATUS, usePurchaseOrders, type PurchaseOrder } from './api'

/** Órdenes de compra: pedido al proveedor; se reciben total o parcialmente con una compra. */
export default function OrdenesPage() {
  const { companyId, money, can } = useActiveCompany()
  const nav = useNavigate()
  const toast = useToast()
  const [status, setStatus] = useState('pendientes')
  const [detail, setDetail] = useState<PurchaseOrder | null>(null)
  const [cancel, setCancel] = useState<PurchaseOrder | null>(null)
  const q = usePurchaseOrders(companyId, status)

  const open = (o: PurchaseOrder) => loadPurchaseOrder(o.id).then(setDetail).catch((e) => toast.error(friendlyError(e)))

  return (
    <>
      <PageHeader title="Órdenes de compra" subtitle="Pedidos a proveedores pendientes de recibir"
        actions={can('compras.crear') && <Link to="/compras/ordenes/nueva" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand-700 px-3 text-sm font-medium text-white hover:bg-brand-800"><Plus className="size-4" /> Nueva orden</Link>} />
      <Card>
        <div className="mb-3 flex flex-wrap gap-3">
          <Select aria-label="Estado" className="max-w-56" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="pendientes">Pendientes de recibir</option><option value="recibida">Recibidas</option><option value="cancelada">Canceladas</option><option value="">Todas</option>
          </Select>
        </div>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
          <DataTable rows={q.data ?? []} rowKey={(r) => r.id} onRowClick={(r) => void open(r)} empty="No hay órdenes de compra"
            actions={(r) => ['emitida', 'parcial'].includes(r.status) && (
              <div className="flex gap-1">
                {can('compras.recibir') && <Button variant="secondary" className="min-h-8! py-1!" icon={<PackageCheck className="size-4" />} onClick={(e) => { e.stopPropagation(); nav(`/compras/nueva?orden=${r.id}`) }}>Recibir</Button>}
                {can(['compras.crear', 'compras.anular']) && <Button variant="ghost" className="min-h-8! py-1!" aria-label="Cancelar orden" icon={<Ban className="size-4 text-red-600" />} onClick={(e) => { e.stopPropagation(); setCancel(r) }} />}
              </div>
            )}
            columns={[
              { key: 'n', header: 'Número', cell: (r) => <b className="font-mono">{r.number}</b> },
              { key: 'f', header: 'Fecha', cell: (r) => formatDate(r.created_at) },
              { key: 'p', header: 'Proveedor', cell: (r) => r.suppliers?.trade_name },
              { key: 'e', header: 'Entrega esperada', cell: (r) => formatDate(r.expected_date) },
              { key: 't', header: 'Total', cell: (r) => formatMoney(r.total, money) },
              { key: 's', header: 'Estado', cell: (r) => <Badge tone={PO_STATUS[r.status].tone}>{PO_STATUS[r.status].label}</Badge> },
            ]} />
        )}
      </Card>
      {detail && (
        <Modal open size="lg" title={`Orden ${detail.number} · ${detail.suppliers?.trade_name ?? ''}`} onClose={() => setDetail(null)}>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500"><tr><th>Producto</th><th className="text-right">Pedido</th><th className="text-right">Recibido</th><th className="text-right">Costo</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {[...(detail.purchase_order_items ?? [])].sort((a, b) => a.line_no - b.line_no).map((i) => (
                <tr key={i.id}><td className="py-1"><span className="font-mono text-xs">{i.products?.code}</span> {i.products?.name}</td>
                  <td className="text-right">{formatQty(i.quantity)}</td>
                  <td className={`text-right ${Number(i.received_qty) < Number(i.quantity) ? 'text-amber-700' : 'text-emerald-700'}`}>{formatQty(i.received_qty)}</td>
                  <td className="text-right">{formatMoney(i.unit_cost, money)}</td></tr>
              ))}
            </tbody>
          </table>
          {detail.notes && <p className="mt-3 text-sm text-slate-600">{detail.notes}</p>}
          {detail.cancel_reason && <p className="mt-3 text-sm text-red-700">Cancelada: {detail.cancel_reason}</p>}
        </Modal>
      )}
      {cancel && <CancelOrder order={cancel} onClose={() => setCancel(null)} onDone={() => { setCancel(null); void q.refetch() }} />}
    </>
  )
}

function CancelOrder({ order, onClose, onDone }: { order: PurchaseOrder; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    if (reason.trim().length < 5) return setErr('Indique el motivo')
    setBusy(true); setErr(null)
    try { await rpc('cancel_purchase_order', { p_order: order.id, p_reason: reason.trim() }); toast.success(`Orden ${order.number} cancelada`); onDone() }
    catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open title={`Cancelar orden ${order.number}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Volver</Button><Button variant="danger" loading={busy} onClick={() => void save()}>Cancelar orden</Button></>}>
      <ErrorBox error={err} />
      <Field label="Motivo">{(i) => <Textarea id={i} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
    </Modal>
  )
}

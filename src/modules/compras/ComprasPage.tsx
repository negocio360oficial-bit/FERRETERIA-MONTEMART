import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Ban, Plus } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatDate, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, useToast } from '@/components/ui'
import { formatQty, useSuppliers } from '@/modules/inventario/api'
import { rpc } from '@/modules/pos/api'
import { one, usePurchases, type Purchase } from './api'

/** Catálogo de compras registradas, con detalle y anulación. */
export default function ComprasPage() {
  const { companyId, money, can } = useActiveCompany()
  const toast = useToast()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState('aplicada')
  const [supplier, setSupplier] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [detail, setDetail] = useState<Purchase | null>(null)
  const [voiding, setVoiding] = useState<Purchase | null>(null)
  const suppliers = useSuppliers(companyId)
  const q = usePurchases(companyId, { status, supplier, from, to })

  async function open(id: string) {
    const { data, error } = await supabase.from('purchases')
      .select('*, suppliers(trade_name), warehouses(name), purchase_orders(number), accounts_payable(balance, due_date, status), purchase_items(line_no, quantity, unit_cost, line_total, lot_number, exp_date, products(code, name))')
      .eq('id', id).single()
    if (error) toast.error(friendlyError(error)); else setDetail(data as Purchase)
  }
  const docParam = params.get('doc')
  useEffect(() => { if (docParam) { void open(docParam); setParams({}, { replace: true }) } }, [docParam]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHeader title="Compras" subtitle="Facturas de proveedores recibidas"
        actions={can('compras.recibir') && <Link to="/compras/nueva" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand-700 px-3 text-sm font-medium text-white hover:bg-brand-800"><Plus className="size-4" /> Nueva compra</Link>} />
      <Card>
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <Select aria-label="Proveedor" className="max-w-64" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">Todos los proveedores</option>
            {suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.trade_name}</option>)}
          </Select>
          <Select aria-label="Estado" className="max-w-40" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="aplicada">Aplicadas</option><option value="anulada">Anuladas</option><option value="">Todas</option>
          </Select>
          <Field label="Desde">{(i) => <Input id={i} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="Hasta">{(i) => <Input id={i} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
        </div>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
          <DataTable rows={q.data ?? []} rowKey={(r) => r.id} onRowClick={(r) => void open(r.id)} empty="No hay compras en el filtro"
            actions={can('compras.anular') ? (r) => r.status === 'aplicada' && (
              <Button variant="ghost" className="min-h-8! py-1!" aria-label="Anular compra" icon={<Ban className="size-4 text-red-600" />} onClick={(e) => { e.stopPropagation(); setVoiding(r) }} />
            ) : undefined}
            columns={[
              { key: 'n', header: 'Número', cell: (r) => <b className="font-mono">{r.number}</b> },
              { key: 'f', header: 'Fecha factura', cell: (r) => formatDate(r.invoice_date) },
              { key: 'p', header: 'Proveedor', cell: (r) => r.suppliers?.trade_name },
              { key: 'i', header: 'Factura', cell: (r) => r.supplier_invoice },
              { key: 'c', header: 'Condición', cell: (r) => (r.payment_type === 'contado' ? 'Contado' : 'Crédito') },
              { key: 't', header: 'Total', cell: (r) => formatMoney(r.total, money) },
              { key: 's', header: 'Saldo', cell: (r) => { const ap = one(r.accounts_payable); return r.status === 'anulada' ? <Badge tone="slate">Anulada</Badge> : ap && Number(ap.balance) > 0 ? <b>{formatMoney(ap.balance, money)}</b> : <Badge tone="green">Pagada</Badge> } },
            ]} />
        )}
      </Card>
      {detail && (
        <Modal open size="xl" title={`Compra ${detail.number} · ${detail.suppliers?.trade_name ?? ''}`} onClose={() => setDetail(null)}>
          <div className="mb-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <p><span className="text-slate-500">Factura:</span> {detail.supplier_invoice ?? '—'}</p>
            <p><span className="text-slate-500">Fecha:</span> {formatDate(detail.invoice_date)}</p>
            <p><span className="text-slate-500">Bodega:</span> {detail.warehouses?.name}</p>
            <p><span className="text-slate-500">Orden:</span> {detail.purchase_orders?.number ?? '—'}</p>
            <p><span className="text-slate-500">Condición:</span> {detail.payment_type === 'contado' ? 'Contado' : 'Crédito'}</p>
            {one(detail.accounts_payable) && <p><span className="text-slate-500">Vence:</span> {formatDate(one(detail.accounts_payable)!.due_date)}</p>}
            {one(detail.accounts_payable) && <p><span className="text-slate-500">Saldo:</span> <b>{formatMoney(one(detail.accounts_payable)!.balance, money)}</b></p>}
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500"><tr><th>Producto</th><th>Lote</th><th className="text-right">Cant.</th><th className="text-right">Costo</th><th className="text-right">Importe</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {[...(detail.purchase_items ?? [])].sort((a, b) => a.line_no - b.line_no).map((i) => (
                <tr key={i.line_no}><td className="py-1"><span className="font-mono text-xs">{i.products?.code}</span> {i.products?.name}</td>
                  <td>{i.lot_number ?? ''}{i.exp_date ? ` · ${formatDate(i.exp_date)}` : ''}</td>
                  <td className="text-right">{formatQty(i.quantity)}</td><td className="text-right">{formatMoney(i.unit_cost, money)}</td><td className="text-right">{formatMoney(i.line_total, money)}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 ml-auto max-w-xs text-sm">
            <p className="flex justify-between"><span>Subtotal</span><span>{formatMoney(detail.subtotal, money)}</span></p>
            {Number(detail.discount) > 0 && <p className="flex justify-between"><span>Descuento</span><span>-{formatMoney(detail.discount, money)}</span></p>}
            <p className="flex justify-between"><span>IVA</span><span>{formatMoney(detail.tax_total, money)}</span></p>
            <p className="flex justify-between font-bold"><span>Total</span><span>{formatMoney(detail.total, money)}</span></p>
          </div>
          {detail.notes && <p className="mt-2 text-sm text-slate-600">{detail.notes}</p>}
          {detail.void_reason && <p className="mt-2 text-sm text-red-700">Anulada: {detail.void_reason}</p>}
        </Modal>
      )}
      {voiding && <VoidPurchase purchase={voiding} onClose={() => setVoiding(null)} onDone={() => {
        setVoiding(null)
        for (const k of ['purchases', 'purchase_orders', 'payables', 'supplier_payables', 'supplier_payments', 'products']) void qc.invalidateQueries({ queryKey: [k] })
      }} />}
    </>
  )
}

function VoidPurchase({ purchase, onClose, onDone }: { purchase: Purchase; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    if (reason.trim().length < 5) return setErr('Indique el motivo de la anulación')
    setBusy(true); setErr(null)
    try { await rpc('void_purchase', { p_purchase: purchase.id, p_reason: reason.trim() }); toast.success(`Compra ${purchase.number} anulada`); onDone() }
    catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open title={`Anular compra ${purchase.number}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Volver</Button><Button variant="danger" loading={busy} onClick={() => void save()}>Anular compra</Button></>}>
      <div className="flex flex-col gap-3">
        <p className="text-sm">La mercancía sale del inventario y se anula la cuenta por pagar. Si tiene abonos, anúlelos primero en Cuentas por pagar.</p>
        <ErrorBox error={err} />
        <Field label="Motivo">{(i) => <Textarea id={i} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      </div>
    </Modal>
  )
}

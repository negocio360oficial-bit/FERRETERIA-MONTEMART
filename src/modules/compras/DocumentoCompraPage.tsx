import { useEffect, useMemo, useState } from 'react'
import { newUuid } from '@/lib/uuid'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Trash2 } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { addMoney, formatMoney, roundMoney } from '@/lib/money'
import { Button, Card, ErrorBox, Field, Input, PageHeader, Select, Spinner, Textarea, Toggle, useConfirm, useToast } from '@/components/ui'
import { ProductPicker } from '@/modules/inventario/ProductPicker'
import { formatQty, pickWarehouse, useSuppliers, useWarehouses, warehouseLabel } from '@/modules/inventario/api'
import { rpc, usePaymentMethods } from '@/modules/pos/api'
import { loadPurchaseOrder, type PurchaseOrder } from './api'

type Line = {
  product_id: string; code: string; name: string; unit_code: string; allow_decimals: boolean; tracks_lots: boolean
  quantity: string; unit_cost: string; lot_number: string; exp_date: string; pending?: number
}
const num = (s: string) => Number(s.replace(',', '.'))

/**
 * Orden de compra (mode="orden", no mueve inventario) o compra / recepción con
 * factura del proveedor (mode="compra"): entra al inventario, actualiza costo
 * promedio y crea la cuenta por pagar. Todo lo valida y aplica el servidor.
 */
export default function DocumentoCompraPage({ mode }: { mode: 'orden' | 'compra' }) {
  const { companyId, branch, money } = useActiveCompany()
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const [params] = useSearchParams()
  const orderId = mode === 'compra' ? params.get('orden') : null
  const whs = useWarehouses(companyId)
  const suppliers = useSuppliers(companyId)
  const methods = usePaymentMethods(companyId)
  const [order, setOrder] = useState<PurchaseOrder | null>(null)
  const [loadingOrder, setLoadingOrder] = useState(!!orderId)
  const [warehouse, setWarehouse] = useState('')
  const [supplier, setSupplier] = useState('')
  const [notes, setNotes] = useState('')
  const [expected, setExpected] = useState('')
  const [invoice, setInvoice] = useState('')
  const [invoiceDate, setInvoiceDate] = useState('')
  const [payType, setPayType] = useState<'contado' | 'credito'>('credito')
  const [dueDate, setDueDate] = useState('')
  const [discount, setDiscount] = useState('')
  const [tax, setTax] = useState('')
  const [methodId, setMethodId] = useState('')
  const [reference, setReference] = useState('')
  const [fromRegister, setFromRegister] = useState(false)
  const [lines, setLines] = useState<Line[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [requestId, setRequestId] = useState(() => newUuid())

  useEffect(() => { if (!warehouse && whs.data && !orderId) setWarehouse(pickWarehouse(whs.data, branch?.id)?.id ?? '') }, [whs.data, warehouse, branch?.id, orderId])
  useEffect(() => {
    if (!orderId) return
    let alive = true
    loadPurchaseOrder(orderId).then((o) => {
      if (!alive) return
      if (!['emitida', 'parcial'].includes(o.status)) { setErr(`La orden ${o.number} ya está ${o.status}`); return }
      setOrder(o); setWarehouse(o.warehouse_id); setSupplier(o.supplier_id)
      setLines([...(o.purchase_order_items ?? [])].sort((a, b) => a.line_no - b.line_no)
        .filter((i) => Number(i.quantity) > Number(i.received_qty))
        .map((i) => ({
          product_id: i.product_id, code: i.products?.code ?? '', name: i.products?.name ?? '', unit_code: i.products?.product_units?.code ?? '',
          allow_decimals: i.products?.product_units?.allow_decimals ?? false, tracks_lots: i.products?.tracks_lots ?? false,
          quantity: String(Number(i.quantity) - Number(i.received_qty)), unit_cost: String(Number(i.unit_cost)), lot_number: '', exp_date: '',
          pending: Number(i.quantity) - Number(i.received_qty),
        })))
    }).catch((e) => alive && setErr(friendlyError(e))).finally(() => alive && setLoadingOrder(false))
    return () => { alive = false }
  }, [orderId])

  const activeWh = useMemo(() => (whs.data ?? []).filter((w) => w.status === 'activo'), [whs.data])
  const payMethods = (methods.data ?? []).filter((m) => m.status === 'activo' && m.kind !== 'credito')
  const method = payMethods.find((m) => m.id === methodId) ?? payMethods.find((m) => m.kind === 'efectivo') ?? payMethods[0]
  const sub = addMoney(lines.map((l) => roundMoney((num(l.quantity) || 0) * (num(l.unit_cost) || 0))))
  const total = roundMoney(sub - (num(discount) || 0) + (num(tax) || 0))
  const setLine = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const isCompra = mode === 'compra'

  async function submit() {
    setErr(null)
    if (!warehouse) return setErr('Seleccione la bodega')
    if (!supplier) return setErr('Seleccione el proveedor')
    if (!lines.length) return setErr('Agregue al menos un producto')
    for (const l of lines) {
      const qn = num(l.quantity)
      if (!Number.isFinite(qn) || qn <= 0) return setErr(`Cantidad no válida en ${l.code}`)
      if (!l.allow_decimals && !Number.isInteger(qn)) return setErr(`${l.code} se maneja en ${l.unit_code}: solo cantidades enteras`)
      if (l.unit_cost.trim() === '' || !Number.isFinite(num(l.unit_cost)) || num(l.unit_cost) < 0) return setErr(`Indique el costo de ${l.code}`)
      if (isCompra && l.tracks_lots && !l.lot_number.trim()) return setErr(`Indique el lote de ${l.code}`)
    }
    if (isCompra) {
      if (total <= 0) return setErr('El total de la compra debe ser mayor que cero')
      if (payType === 'contado') {
        if (!method) return setErr('Seleccione la forma de pago')
        if (method.requires_reference && !reference.trim()) return setErr(`Indique la referencia del pago con ${method.name}`)
      }
    }
    const what = isCompra ? `la compra por ${formatMoney(total, money)}` : `la orden de compra por ${formatMoney(sub, money)}`
    if (!(await confirm({ title: isCompra ? 'Registrar compra' : 'Emitir orden de compra', confirmText: isCompra ? 'Registrar' : 'Emitir',
      message: isCompra ? `Se registrará ${what}: la mercancía entra al inventario y se crea la cuenta por pagar. No se edita; solo se anula.` : `Se emitirá ${what}. No mueve inventario.` }))) return
    setSaving(true)
    try {
      const base = { warehouse_id: warehouse, supplier_id: supplier, notes: notes.trim() || null, client_request_id: requestId }
      const r = isCompra
        ? await rpc<{ id: string; number: string }>('create_purchase', {
          p_company: companyId,
          p_pu: {
            ...base, order_id: order?.id ?? null, supplier_invoice: invoice.trim() || null, invoice_date: invoiceDate || null, payment_type: payType,
            due_date: payType === 'credito' && dueDate ? dueDate : null, discount: num(discount) || 0, tax_total: num(tax) || 0,
            payment: payType === 'contado' && method ? { method_id: method.id, reference: reference.trim() || null, from_register: method.kind === 'efectivo' && fromRegister } : null,
            lines: lines.map((l) => ({ product_id: l.product_id, quantity: num(l.quantity), unit_cost: num(l.unit_cost), lot_number: l.lot_number.trim() || null, exp_date: l.exp_date || null })),
          },
        })
        : await rpc<{ id: string; number: string }>('save_purchase_order', {
          p_company: companyId,
          p_po: { ...base, expected_date: expected || null, lines: lines.map((l) => ({ product_id: l.product_id, quantity: num(l.quantity), unit_cost: num(l.unit_cost) })) },
        })
      toast.success(`${isCompra ? 'Compra' : 'Orden de compra'} ${r.number} registrada`)
      setRequestId(newUuid())
      for (const k of ['purchases', 'purchase_orders', 'payables', 'supplier_payables', 'supplier_payments', 'products', 'product_search']) void qc.invalidateQueries({ queryKey: [k] })
      nav(isCompra ? `/compras?doc=${r.id}` : '/compras/ordenes')
    } catch (e) { setErr(friendlyError(e)) } finally { setSaving(false) }
  }

  if (loadingOrder) return <Spinner label="Cargando la orden de compra…" />
  return (
    <>
      <PageHeader title={isCompra ? (order ? `Recibir orden ${order.number}` : 'Nueva compra') : 'Nueva orden de compra'}
        subtitle={isCompra ? 'Factura del proveedor: entra al inventario y genera la cuenta por pagar' : 'Pedido al proveedor (no mueve inventario)'}
        actions={<Link to={isCompra ? '/compras' : '/compras/ordenes'} className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100"><ArrowLeft className="size-4" /> Volver</Link>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Datos">
          <div className="flex flex-col gap-3">
            <Field label="Proveedor">{(i) => (
              <Select id={i} value={supplier} disabled={!!order} onChange={(e) => setSupplier(e.target.value)}>
                <option value="">Seleccione…</option>
                {suppliers.data?.filter((s) => s.status === 'activo' || s.id === supplier).map((s) => <option key={s.id} value={s.id}>{s.trade_name}</option>)}
              </Select>
            )}</Field>
            <Field label="Bodega que recibe">{(i) => (
              <Select id={i} value={warehouse} disabled={!!order} onChange={(e) => setWarehouse(e.target.value)}>
                <option value="">Seleccione…</option>
                {activeWh.map((w) => <option key={w.id} value={w.id}>{warehouseLabel(w)}</option>)}
              </Select>
            )}</Field>
            {!isCompra && <Field label="Fecha esperada de entrega">{(i) => <Input id={i} type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />}</Field>}
            {isCompra && <>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Factura del proveedor">{(i) => <Input id={i} maxLength={40} value={invoice} onChange={(e) => setInvoice(e.target.value.toUpperCase())} />}</Field>
                <Field label="Fecha de factura">{(i) => <Input id={i} type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />}</Field>
              </div>
              <Field label="Condición de pago">{(i) => (
                <Select id={i} value={payType} onChange={(e) => setPayType(e.target.value as 'contado' | 'credito')}>
                  <option value="credito">Crédito (cuenta por pagar)</option><option value="contado">Contado (se paga ahora)</option>
                </Select>
              )}</Field>
              {payType === 'credito' && <Field label="Vencimiento" hint="Vacío: fecha de factura + días de crédito del proveedor">{(i) => <Input id={i} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />}</Field>}
              {payType === 'contado' && <>
                <Field label="Forma de pago">{(i) => (
                  <Select id={i} value={method?.id ?? ''} onChange={(e) => setMethodId(e.target.value)}>
                    {payMethods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </Select>
                )}</Field>
                {method?.requires_reference && <Field label="Referencia">{(i) => <Input id={i} value={reference} onChange={(e) => setReference(e.target.value)} />}</Field>}
                {method?.kind === 'efectivo' && <Toggle checked={fromRegister} onChange={setFromRegister} label="Pagar con efectivo de mi caja (turno abierto)" />}
              </>}
            </>}
            <Field label="Notas">{(i) => <Textarea id={i} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
          </div>
        </Card>

        <Card title={`Productos (${lines.length})`} className="lg:col-span-2">
          {!order && <ProductPicker companyId={companyId} warehouseId={warehouse || undefined} autoFocus
            filter={(p) => !p.is_kit && !p.is_service}
            exclude={(p) => (lines.some((l) => l.product_id === p.id) ? 'Ese producto ya está en la lista: modifique su cantidad' : null)}
            onPick={(p) => setLines([...lines, { product_id: p.id, code: p.code, name: p.name, unit_code: p.unit_code, allow_decimals: p.allow_decimals,
              tracks_lots: p.tracks_lots, quantity: '1', unit_cost: '', lot_number: '', exp_date: '' }])} />}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead className="bg-blue-700 text-left text-xs uppercase text-white">
                <tr>
                  <th className="px-2 py-2">Producto</th><th className="px-2 py-2">Cantidad</th><th className="px-2 py-2">Costo unit.</th>
                  {isCompra && lines.some((l) => l.tracks_lots) && <th className="px-2 py-2">Lote / caducidad</th>}
                  <th className="px-2 py-2 text-right">Importe</th><th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((l, i) => (
                  <tr key={l.product_id}>
                    <td className="px-2 py-2"><span className="font-mono text-xs text-slate-500">{l.code}</span><br />{l.name} <span className="text-xs text-slate-500">({l.unit_code})</span>
                      {l.pending != null && <span className="block text-xs text-amber-700">Pendiente en la orden: {formatQty(l.pending, l.allow_decimals)}</span>}</td>
                    <td className="px-2 py-2"><Input aria-label={`Cantidad de ${l.code}`} className="w-24" inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} /></td>
                    <td className="px-2 py-2"><Input aria-label={`Costo de ${l.code}`} className="w-28" inputMode="decimal" placeholder="0.00" value={l.unit_cost} onChange={(e) => setLine(i, { unit_cost: e.target.value })} /></td>
                    {isCompra && lines.some((x) => x.tracks_lots) && (
                      <td className="px-2 py-2">{l.tracks_lots ? (
                        <div className="flex flex-col gap-1">
                          <Input aria-label="Lote" placeholder="Lote" maxLength={40} value={l.lot_number} onChange={(e) => setLine(i, { lot_number: e.target.value.toUpperCase() })} />
                          <Input aria-label="Caducidad" type="date" value={l.exp_date} onChange={(e) => setLine(i, { exp_date: e.target.value })} />
                        </div>
                      ) : <span className="text-xs text-slate-400">—</span>}</td>
                    )}
                    <td className="px-2 py-2 text-right">{formatMoney(roundMoney((num(l.quantity) || 0) * (num(l.unit_cost) || 0)), money)}</td>
                    <td className="px-2 py-2 text-right"><Button variant="ghost" aria-label="Quitar" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="size-4 text-red-600" /></Button></td>
                  </tr>
                ))}
                {lines.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-slate-500">Escanee o busque los productos.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-slate-100 pt-3">
            {isCompra ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div><p className="text-xs text-slate-500">Subtotal</p><b>{formatMoney(sub, money)}</b></div>
                <Field label="Descuento">{(i) => <Input id={i} className="w-28" inputMode="decimal" placeholder="0.00" value={discount} onChange={(e) => setDiscount(e.target.value)} />}</Field>
                <Field label="IVA">{(i) => <Input id={i} className="w-28" inputMode="decimal" placeholder="0.00" value={tax} onChange={(e) => setTax(e.target.value)} />}</Field>
                <div><p className="text-xs text-slate-500">Total</p><b className="text-lg">{formatMoney(total, money)}</b></div>
              </div>
            ) : <span className="text-sm">Total estimado: <b>{formatMoney(sub, money)}</b></span>}
            <Button onClick={() => void submit()} loading={saving} disabled={!lines.length}>{isCompra ? 'Registrar compra' : 'Emitir orden'}</Button>
          </div>
          <div className="mt-2"><ErrorBox error={err} /></div>
        </Card>
      </div>
    </>
  )
}

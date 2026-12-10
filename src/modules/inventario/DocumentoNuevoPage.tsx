import { useEffect, useMemo, useState } from 'react'
import { newUuid } from '@/lib/uuid'
import { useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Trash2 } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { assertRpcOk, friendlyError } from '@/lib/errors'
import { addMoney, formatMoney } from '@/lib/money'
import { Button, Card, ErrorBox, Field, Input, PageHeader, Select, Textarea, useConfirm, useToast } from '@/components/ui'
import { ProductPicker } from './ProductPicker'
import { DOC_TYPES, formatQty, pickWarehouse, REASONS, useSuppliers, useWarehouses, warehouseLabel, type DocType, type ProductRow } from './api'

type Line = { p: ProductRow; quantity: string; unit_cost: string; lot_number: string; exp_date: string }
const num = (s: string) => Number(s.replace(',', '.'))

export default function DocumentoNuevoPage() {
  const { tipo } = useParams()
  const type = tipo as DocType
  const { companyId, can, branch, money } = useActiveCompany()
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const whs = useWarehouses(companyId)
  const suppliers = useSuppliers(companyId, type === 'entrada')
  const [warehouse, setWarehouse] = useState('')
  const [target, setTarget] = useState('')
  const [reason, setReason] = useState('')
  const [supplier, setSupplier] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [requestId, setRequestId] = useState(() => newUuid())
  const seeCosts = can('productos.ver_costos')

  const valid = type in DOC_TYPES
  useEffect(() => { if (valid) setReason(REASONS[type][0][0]) }, [type, valid])
  useEffect(() => { if (!warehouse && whs.data) setWarehouse(pickWarehouse(whs.data, branch?.id)?.id ?? '') }, [whs.data, warehouse, branch?.id])
  const active = useMemo(() => (whs.data ?? []).filter((w) => w.status === 'activo'), [whs.data])

  if (!valid) return <Navigate to="/" replace />
  const meta = DOC_TYPES[type]
  if (!can(meta.perm)) return <ErrorBox error="No tiene permiso para esta operación de inventario." />

  const total = type === 'entrada' ? addMoney(lines.map((l) => (l.unit_cost ? num(l.unit_cost) * num(l.quantity || '0') : 0))) : 0
  const setLine = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)))

  async function submit() {
    setErr(null)
    if (!warehouse) return setErr('Seleccione la bodega')
    if (type === 'traslado' && (!target || target === warehouse)) return setErr('Seleccione una bodega destino distinta')
    if (lines.length === 0) return setErr('Agregue al menos un producto')
    for (const l of lines) {
      const q = num(l.quantity)
      if (!l.quantity || Number.isNaN(q) || q === 0 || (type !== 'ajuste' && q < 0)) return setErr(`Cantidad no válida en ${l.p.code}`)
      if (!l.p.allow_decimals && !Number.isInteger(q)) return setErr(`${l.p.code} se maneja en ${l.p.unit_code}: solo cantidades enteras`)
      if (l.p.tracks_lots && (type === 'entrada' || (type === 'ajuste' && q > 0)) && !l.lot_number.trim()) return setErr(`Indique el lote de ${l.p.code}`)
      if (l.unit_cost && (Number.isNaN(num(l.unit_cost)) || num(l.unit_cost) < 0)) return setErr(`Costo no válido en ${l.p.code}`)
    }
    if (type === 'entrada' && reason === 'compra_directa' && !supplier) return setErr('Seleccione el proveedor')
    if (!(await confirm({ title: `Aplicar ${meta.short.toLowerCase()}`, message: `Se aplicarán ${lines.length} producto(s) al inventario. Esta operación no se puede editar; solo anular.`, confirmText: 'Aplicar' }))) return
    setSaving(true)
    try {
      const { data, error } = await supabase.rpc('post_inventory_document', {
        p_company: companyId,
        p_doc: {
          doc_type: type, warehouse_id: warehouse, target_warehouse_id: type === 'traslado' ? target : null, reason, notes,
          supplier_id: supplier || null, client_request_id: requestId,
          lines: lines.map((l) => ({
            product_id: l.p.id, quantity: num(l.quantity), unit_cost: l.unit_cost ? num(l.unit_cost) : null,
            lot_number: l.lot_number.trim() || null, exp_date: l.exp_date || null,
          })),
        },
      })
      if (error) throw error
      const r = assertRpcOk(data)
      toast.success(`${meta.short} ${r.number as string} aplicada`)
      await qc.invalidateQueries({ queryKey: ['products', companyId] })
      await qc.invalidateQueries({ queryKey: ['inv_docs', companyId] })
      setRequestId(newUuid())
      nav(`/inventario/documentos?doc=${r.id as string}`)
    } catch (e) {
      setErr(friendlyError(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <PageHeader title={meta.label} subtitle="Escanee o busque los productos; el servidor valida existencias y permisos"
        actions={<Link to="/inventario/documentos" className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100"><ArrowLeft className="size-4" /> Historial</Link>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Datos del documento">
          <div className="flex flex-col gap-3">
            <Field label={type === 'traslado' ? 'Bodega origen' : 'Bodega'}>{(i) => (
              <Select id={i} value={warehouse} onChange={(e) => setWarehouse(e.target.value)}>
                {active.map((w) => <option key={w.id} value={w.id}>{warehouseLabel(w)}</option>)}
              </Select>
            )}</Field>
            {type === 'traslado' && <Field label="Bodega destino" hint={active.length < 2 ? 'Cree otra sucursal o bodega para poder trasladar' : undefined}>{(i) => (
              <Select id={i} value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">Seleccione…</option>
                {active.filter((w) => w.id !== warehouse).map((w) => <option key={w.id} value={w.id}>{warehouseLabel(w)}</option>)}
              </Select>
            )}</Field>}
            {type !== 'traslado' && <Field label="Motivo">{(i) => (
              <Select id={i} value={reason} onChange={(e) => setReason(e.target.value)}>
                {REASONS[type].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            )}</Field>}
            {type === 'entrada' && <Field label={reason === 'compra_directa' ? 'Proveedor *' : 'Proveedor'}>{(i) => (
              <Select id={i} value={supplier} onChange={(e) => setSupplier(e.target.value)}>
                <option value="">Sin proveedor</option>
                {suppliers.data?.filter((s) => s.status === 'activo').map((s) => <option key={s.id} value={s.id}>{s.trade_name}</option>)}
              </Select>
            )}</Field>}
            <Field label="Comentario">{(i) => <Textarea id={i} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
            {type === 'ajuste' && <p className="text-xs text-slate-500">En ajustes use cantidad positiva para sumar y negativa para restar.</p>}
          </div>
        </Card>

        <Card title={`Productos (${lines.length})`} className="lg:col-span-2">
          <ProductPicker companyId={companyId} warehouseId={warehouse || undefined} autoFocus
            filter={(p) => !p.is_kit && !p.is_service}
            exclude={(p) => (lines.some((l) => l.p.id === p.id) ? 'Ese producto ya está en la lista: modifique su cantidad' : null)}
            onPick={(p) => setLines([...lines, { p, quantity: '1', unit_cost: '', lot_number: '', exp_date: '' }])} />
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="bg-blue-700 text-left text-xs uppercase text-white">
                <tr>
                  <th className="px-2 py-2">Producto</th>
                  <th className="px-2 py-2 text-right">Exist.</th>
                  <th className="px-2 py-2">Cantidad</th>
                  {type === 'entrada' && seeCosts && <th className="px-2 py-2">Costo unit.</th>}
                  {lines.some((l) => l.p.tracks_lots) && (type === 'entrada' || type === 'ajuste') && <th className="px-2 py-2">Lote / caducidad</th>}
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((l, i) => (
                  <tr key={l.p.id}>
                    <td className="px-2 py-2"><span className="font-mono text-xs text-slate-500">{l.p.code}</span><br />{l.p.name} <span className="text-xs text-slate-500">({l.p.unit_code})</span></td>
                    <td className="px-2 py-2 text-right">{formatQty(l.p.quantity, l.p.allow_decimals)}</td>
                    <td className="px-2 py-2"><Input aria-label={`Cantidad de ${l.p.code}`} className="w-24" inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} /></td>
                    {type === 'entrada' && seeCosts && <td className="px-2 py-2"><Input aria-label={`Costo de ${l.p.code}`} className="w-28" inputMode="decimal" placeholder="Opcional" value={l.unit_cost} onChange={(e) => setLine(i, { unit_cost: e.target.value })} /></td>}
                    {lines.some((x) => x.p.tracks_lots) && (type === 'entrada' || type === 'ajuste') && (
                      <td className="px-2 py-2">
                        {l.p.tracks_lots ? (
                          <div className="flex flex-col gap-1">
                            <Input aria-label="Lote" placeholder="Lote" maxLength={40} value={l.lot_number} onChange={(e) => setLine(i, { lot_number: e.target.value.toUpperCase() })} />
                            {type === 'entrada' && <Input aria-label="Caducidad" type="date" value={l.exp_date} onChange={(e) => setLine(i, { exp_date: e.target.value })} />}
                          </div>
                        ) : <span className="text-xs text-slate-400">—</span>}
                      </td>
                    )}
                    <td className="px-2 py-2 text-right"><Button variant="ghost" aria-label="Quitar" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="size-4 text-red-600" /></Button></td>
                  </tr>
                ))}
                {lines.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-slate-500">Escanee o busque productos para agregarlos.</td></tr>}
              </tbody>
            </table>
          </div>
          {lines.some((l) => l.p.tracks_lots) && type !== 'entrada' && <p className="mt-2 text-xs text-slate-500">Productos con lote: las salidas toman primero los lotes que vencen antes (FEFO).</p>}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            {type === 'entrada' && seeCosts ? <span className="text-sm">Total al costo: <b>{formatMoney(total, money)}</b></span> : <span />}
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setLines([])} disabled={lines.length === 0 || saving}>Limpiar</Button>
              <Button onClick={submit} loading={saving} disabled={lines.length === 0}>Aplicar {meta.short.toLowerCase()}</Button>
            </div>
          </div>
          <div className="mt-2"><ErrorBox error={err} /></div>
        </Card>
      </div>
    </>
  )
}

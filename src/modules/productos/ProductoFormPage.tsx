import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, History, Plus, Trash2, X } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { assertRpcOk, friendlyError } from '@/lib/errors'
import { formatDateTime, formatMoney } from '@/lib/money'
import { Badge, Button, Card, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, Toggle, useToast } from '@/components/ui'
import { ProductPicker } from '@/modules/inventario/ProductPicker'
import { ProductImageCard } from '@/modules/productos/ProductImageCard'
import { useBrands, useCategories, usePriceLists, useSuppliers, useTaxRates, useUnits } from '@/modules/inventario/api'

type KitItem = { component_id: string; code: string; name: string; quantity: string }
type Form = {
  code: string; name: string; description: string; category_id: string; brand_id: string; unit_id: string; tax_rate_id: string
  supplier_id: string; min_stock: string; max_stock: string; is_kit: boolean; tracks_lots: boolean; is_service: boolean
  cost: string; prices: Record<string, string>; barcodes: string[]; kit_items: KitItem[]
}
const empty = (kit: boolean): Form => ({
  code: '', name: '', description: '', category_id: '', brand_id: '', unit_id: '', tax_rate_id: '', supplier_id: '',
  min_stock: '0', max_stock: '', is_kit: kit, tracks_lots: false, is_service: false, cost: '', prices: {}, barcodes: [], kit_items: [],
})
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))

export default function ProductoFormPage() {
  const { id } = useParams()
  const isNew = !id
  const [params] = useSearchParams()
  const { companyId, can, money, timezone } = useActiveCompany()
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const units = useUnits(companyId), taxes = useTaxRates(companyId), cats = useCategories(companyId), brands = useBrands(companyId)
  const lists = usePriceLists(companyId)
  const suppliers = useSuppliers(companyId, can(['proveedores.ver', 'compras.ver', 'inventario.entradas']))
  const [f, setF] = useState<Form | null>(isNew ? empty(params.get('kit') === '1') : null)
  const [bc, setBc] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const seeCosts = can('productos.ver_costos')
  const canEdit = isNew ? can('productos.crear') : can('productos.editar')
  const canPrice = isNew || can('precios.modificar')
  const canCost = isNew || can('productos.editar_costos')

  const loaded = useQuery({
    queryKey: ['product', id],
    enabled: !isNew,
    queryFn: async () => {
      const [p, b, pr, k, c] = await Promise.all([
        supabase.from('products').select('*').eq('id', id!).single(),
        supabase.from('product_barcodes').select('barcode').eq('product_id', id!).order('barcode'),
        supabase.from('product_prices').select('price_list_id,price').eq('product_id', id!),
        supabase.from('product_kit_items').select('component_id,quantity,products!product_kit_items_component_id_fkey(code,name)').eq('kit_id', id!),
        seeCosts ? supabase.from('product_costs').select('avg_cost,last_cost').eq('product_id', id!).maybeSingle() : Promise.resolve({ data: null, error: null }),
      ])
      for (const r of [p, b, pr, k, c]) if (r.error) throw r.error
      return { p: p.data, barcodes: b.data ?? [], prices: pr.data ?? [], kit: k.data ?? [], cost: c.data as { avg_cost: number; last_cost: number } | null }
    },
  })

  useEffect(() => {
    const d = loaded.data
    if (!d || f) return
    setF({
      code: d.p.code, name: d.p.name, description: d.p.description ?? '', category_id: d.p.category_id ?? '', brand_id: d.p.brand_id ?? '',
      unit_id: d.p.unit_id, tax_rate_id: d.p.tax_rate_id ?? '', supplier_id: d.p.supplier_id ?? '', min_stock: String(d.p.min_stock),
      max_stock: d.p.max_stock == null ? '' : String(d.p.max_stock), is_kit: d.p.is_kit, tracks_lots: d.p.tracks_lots, is_service: d.p.is_service,
      cost: d.cost ? String(Number(d.cost.avg_cost)) : '',
      prices: Object.fromEntries(d.prices.map((x) => [x.price_list_id, String(Number(x.price))])),
      barcodes: d.barcodes.map((x) => x.barcode),
      kit_items: d.kit.map((x) => {
        const prod = x.products as unknown as { code: string; name: string } | null
        return { component_id: x.component_id, code: prod?.code ?? '', name: prod?.name ?? '', quantity: String(Number(x.quantity)) }
      }),
    })
  }, [loaded.data, f])

  // Valores por defecto al crear: unidad UND, impuesto predeterminado, categoría General.
  useEffect(() => {
    if (!isNew || !f) return
    const patch: Partial<Form> = {}
    if (!f.unit_id && units.data?.length) patch.unit_id = units.data.find((u) => u.code === 'UND')?.id ?? units.data[0].id
    if (!f.tax_rate_id && taxes.data?.length) patch.tax_rate_id = taxes.data.find((t) => t.is_default)?.id ?? ''
    if (!f.category_id && cats.data?.length === 1) patch.category_id = cats.data[0].id
    if (Object.keys(patch).length) setF({ ...f, ...patch })
  }, [isNew, f, units.data, taxes.data, cats.data])

  const history = useQuery({
    queryKey: ['price_history', id],
    enabled: showHistory && !!id,
    queryFn: async () => {
      const { data, error } = await supabase.from('product_price_history').select('id,price_list_id,old_price,new_price,changed_at')
        .eq('product_id', id!).order('changed_at', { ascending: false }).limit(50)
      if (error) throw error
      return data
    },
  })

  if (!isNew && loaded.isLoading) return <Spinner />
  if (loaded.error) return <ErrorBox error={friendlyError(loaded.error)} />
  if (!f) return <Spinner />

  const set = (patch: Partial<Form>) => setF({ ...f, ...patch })
  const unit = units.data?.find((u) => u.id === f.unit_id)
  const cost = num(f.cost)

  function addBarcode() {
    const v = bc.trim().toUpperCase()
    if (!v) return
    if (!/^[A-Z0-9-]{3,40}$/.test(v)) { setErr('El código de barras solo admite letras, números y guiones (3 a 40)'); return }
    if (!f!.barcodes.includes(v)) set({ barcodes: [...f!.barcodes, v] })
    setBc('')
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setErr(null)
    if (!/^[A-Za-z0-9._/-]{1,30}$/.test(f!.code.trim())) return setErr('Código interno no válido: letras, números y . _ / - (máx. 30)')
    if (f!.name.trim().length < 2) return setErr('El nombre es obligatorio')
    if (f!.is_kit && f!.kit_items.length === 0) return setErr('Agregue al menos un componente al kit')
    for (const [k, v] of Object.entries(f!.prices)) {
      const n = num(v)
      if (n != null && (Number.isNaN(n) || n < 0)) return setErr(`Precio no válido en ${lists.data?.find((l) => l.id === k)?.name}`)
    }
    setSaving(true)
    try {
      const payload: Record<string, unknown> = {
        id: id ?? null, code: f!.code.trim(), name: f!.name.trim(), description: f!.description, category_id: f!.category_id, brand_id: f!.brand_id,
        unit_id: f!.unit_id, tax_rate_id: f!.tax_rate_id, supplier_id: f!.supplier_id, min_stock: f!.min_stock || '0', max_stock: f!.max_stock,
        is_kit: f!.is_kit, tracks_lots: f!.tracks_lots, is_service: f!.is_service, barcodes: f!.barcodes,
        kit_items: f!.kit_items.map((k) => ({ component_id: k.component_id, quantity: num(k.quantity) })),
      }
      if (canPrice) payload.prices = (lists.data ?? []).map((l) => ({ price_list_id: l.id, price: num(f!.prices[l.id] ?? '') }))
      if (seeCosts && canCost && f!.cost.trim() !== '') payload.cost = num(f!.cost)
      const { data, error } = await supabase.rpc('save_product', { p_company: companyId, p: payload })
      if (error) throw error
      const r = assertRpcOk(data)
      toast.success(isNew ? 'Producto creado' : 'Producto actualizado')
      await qc.invalidateQueries({ queryKey: ['products', companyId] })
      if (isNew) nav(`/productos/${r.id as string}`, { replace: true })
      else { await loaded.refetch(); setF(null) }
    } catch (e2) {
      setErr(friendlyError(e2))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <PageHeader title={isNew ? (f.is_kit ? 'Nuevo producto kit' : 'Nuevo producto') : `${f.code} · ${f.name}`}
        subtitle={isNew ? 'Los campos con * son obligatorios' : 'Editar producto'}
        actions={<>
          <Link to="/productos" className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100"><ArrowLeft className="size-4" /> Catálogo</Link>
          {!isNew && <Button type="button" variant="secondary" icon={<History className="size-4" />} onClick={() => setShowHistory(true)}>Historial de precios</Button>}
          {canEdit && <Button type="submit" loading={saving}>Guardar</Button>}
        </>} />
      <ErrorBox error={err} />
      <fieldset disabled={!canEdit} className="mt-3 grid gap-4 lg:grid-cols-3">
        <Card title="Datos generales" className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Código interno *" hint="Ej.: MART-16. Se guarda en mayúsculas.">{(i) => <Input id={i} required maxLength={30} value={f.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} />}</Field>
            <Field label="Unidad de medida *">{(i) => (
              <Select id={i} required value={f.unit_id} onChange={(e) => set({ unit_id: e.target.value })}>
                <option value="">Seleccione…</option>
                {units.data?.filter((u) => u.status === 'activo' || u.id === f.unit_id).map((u) => <option key={u.id} value={u.id}>{u.code} · {u.name}{u.allow_decimals ? ' (decimales)' : ''}</option>)}
              </Select>
            )}</Field>
            <Field label="Descripción / nombre del producto *" className="sm:col-span-2">{(i) => <Input id={i} required maxLength={200} value={f.name} onChange={(e) => set({ name: e.target.value })} />}</Field>
            <Field label="Categoría">{(i) => (
              <Select id={i} value={f.category_id} onChange={(e) => set({ category_id: e.target.value })}>
                <option value="">Sin categoría</option>
                {cats.data?.filter((c) => c.status === 'activo' || c.id === f.category_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            )}</Field>
            <Field label="Marca">{(i) => (
              <Select id={i} value={f.brand_id} onChange={(e) => set({ brand_id: e.target.value })}>
                <option value="">Sin marca</option>
                {brands.data?.filter((b) => b.status === 'activo' || b.id === f.brand_id).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            )}</Field>
            <Field label="Impuesto">{(i) => (
              <Select id={i} value={f.tax_rate_id} onChange={(e) => set({ tax_rate_id: e.target.value })}>
                <option value="">Sin impuesto</option>
                {taxes.data?.filter((t) => t.status === 'activo' || t.id === f.tax_rate_id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            )}</Field>
            <Field label="Proveedor principal">{(i) => (
              <Select id={i} value={f.supplier_id} onChange={(e) => set({ supplier_id: e.target.value })}>
                <option value="">Sin proveedor</option>
                {suppliers.data?.filter((s) => s.status === 'activo' || s.id === f.supplier_id).map((s) => <option key={s.id} value={s.id}>{s.trade_name}</option>)}
              </Select>
            )}</Field>
            <Field label="Notas" className="sm:col-span-2">{(i) => <Textarea id={i} rows={2} value={f.description} onChange={(e) => set({ description: e.target.value })} />}</Field>
          </div>
        </Card>

        <Card title="Tipo y existencias">
          <div className="flex flex-col gap-3">
            <Toggle label="Producto kit (paquete de otros productos)" checked={f.is_kit} onChange={(v) => set({ is_kit: v, tracks_lots: v ? false : f.tracks_lots, is_service: v ? false : f.is_service })} />
            <Toggle label="Maneja lote y fecha de caducidad" checked={f.tracks_lots} onChange={(v) => set({ tracks_lots: v, is_kit: v ? false : f.is_kit, is_service: v ? false : f.is_service })} />
            <Toggle label="Servicio (no maneja existencias)" checked={f.is_service} onChange={(v) => set({ is_service: v, is_kit: v ? false : f.is_kit, tracks_lots: v ? false : f.tracks_lots })} />
            {!f.is_kit && !f.is_service && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Existencia mínima">{(i) => <Input id={i} inputMode="decimal" value={f.min_stock} onChange={(e) => set({ min_stock: e.target.value })} />}</Field>
                <Field label="Existencia máxima">{(i) => <Input id={i} inputMode="decimal" value={f.max_stock} onChange={(e) => set({ max_stock: e.target.value })} />}</Field>
              </div>
            )}
            {unit && <p className="text-xs text-slate-500">Unidad {unit.code}: {unit.allow_decimals ? 'admite cantidades con decimales' : 'solo cantidades enteras'}.</p>}
            {!isNew && <p className="text-xs text-slate-500">Las existencias se modifican solo con entradas, salidas, ajustes o traslados.</p>}
          </div>
        </Card>

        <ProductImageCard companyId={companyId} productId={id ?? null} path={(loaded.data?.p?.image_url as string | null) ?? null}
          canEdit={can('productos.editar')} onChange={() => { void loaded.refetch(); void qc.invalidateQueries({ queryKey: ['products', companyId] }) }} />

        <Card title="Precios de venta" className="lg:col-span-2">
          {!canPrice && <p className="mb-2 text-xs text-amber-700">No tiene permiso para modificar precios.</p>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {lists.data?.map((l) => {
              const p = num(f.prices[l.id] ?? '')
              const margin = seeCosts && cost && p != null && cost > 0 ? ((p - cost) / cost) * 100 : null
              return (
                <Field key={l.id} label={`${l.position}. ${l.name}${l.status === 'activo' ? '' : ' (inactiva)'}`}
                  hint={margin != null ? `Utilidad sobre costo: ${margin.toFixed(1)} %` : undefined}>
                  {(i) => <Input id={i} inputMode="decimal" disabled={!canPrice} placeholder="Sin precio" value={f.prices[l.id] ?? ''} onChange={(e) => set({ prices: { ...f.prices, [l.id]: e.target.value } })} />}
                </Field>
              )
            })}
          </div>
          {seeCosts && (
            <div className="mt-4 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
              <Field label={isNew ? 'Costo inicial' : 'Costo promedio'} hint={isNew ? 'Las entradas recalculan el costo promedio' : canCost ? 'Cambiarlo queda en la bitácora' : 'Sin permiso para modificar'}>
                {(i) => <Input id={i} inputMode="decimal" disabled={!canCost} value={f.cost} onChange={(e) => set({ cost: e.target.value })} />}
              </Field>
              {!isNew && loaded.data?.cost && <div className="text-sm"><p className="font-medium text-slate-700">Último costo</p><p className="mt-2">{formatMoney(loaded.data.cost.last_cost, money)}</p></div>}
            </div>
          )}
        </Card>

        <Card title="Códigos de barras">
          <div className="flex gap-2">
            <Input aria-label="Nuevo código de barras" placeholder="Escanee o escriba" value={bc} onChange={(e) => setBc(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addBarcode() } }} />
            <Button type="button" variant="secondary" onClick={addBarcode} aria-label="Agregar código"><Plus className="size-4" /></Button>
          </div>
          <ul className="mt-3 flex flex-wrap gap-2">
            {f.barcodes.map((b) => (
              <li key={b} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1 font-mono text-xs">
                {b}
                <button type="button" className="rounded-full p-1 hover:bg-slate-200" aria-label={`Quitar ${b}`} onClick={() => set({ barcodes: f.barcodes.filter((x) => x !== b) })}><X className="size-3" /></button>
              </li>
            ))}
            {f.barcodes.length === 0 && <li className="text-sm text-slate-500">Sin códigos de barras.</li>}
          </ul>
        </Card>

        {f.is_kit && (
          <Card title="Componentes del kit" className="lg:col-span-3">
            <p className="mb-2 text-sm text-slate-500">Al vender el kit se descontarán estos productos del inventario (Punto de venta, Fase 3).</p>
            <ProductPicker companyId={companyId} filter={(p) => !p.is_kit && !p.is_service && p.id !== id}
              exclude={(p) => (f.kit_items.some((k) => k.component_id === p.id) ? 'Ese producto ya está en el kit' : null)}
              onPick={(p) => set({ kit_items: [...f.kit_items, { component_id: p.id, code: p.code, name: p.name, quantity: '1' }] })} />
            <ul className="mt-3 divide-y divide-slate-100">
              {f.kit_items.map((k, idx) => (
                <li key={k.component_id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate"><span className="font-mono text-xs text-slate-500">{k.code}</span> {k.name}</span>
                  <Input aria-label="Cantidad" className="w-24" inputMode="decimal" value={k.quantity}
                    onChange={(e) => set({ kit_items: f.kit_items.map((x, j) => (j === idx ? { ...x, quantity: e.target.value } : x)) })} />
                  <Button type="button" variant="ghost" aria-label="Quitar componente" onClick={() => set({ kit_items: f.kit_items.filter((_, j) => j !== idx) })}><Trash2 className="size-4 text-red-600" /></Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </fieldset>

      <Modal open={showHistory} onClose={() => setShowHistory(false)} title="Historial de precios" size="lg">
        {history.isLoading ? <Spinner /> : history.error ? <ErrorBox error={friendlyError(history.error)} /> : (
          <ul className="divide-y divide-slate-100 text-sm">
            {history.data?.map((h) => (
              <li key={h.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span><Badge>{lists.data?.find((l) => l.id === h.price_list_id)?.name ?? 'Lista'}</Badge>{' '}
                  {h.old_price == null ? 'Precio inicial' : formatMoney(h.old_price, money)} → <b>{formatMoney(h.new_price, money)}</b></span>
                <span className="text-slate-500">{formatDateTime(h.changed_at, timezone)}</span>
              </li>
            ))}
            {history.data?.length === 0 && <li className="py-2 text-slate-500">Sin cambios registrados.</li>}
          </ul>
        )}
      </Modal>
    </form>
  )
}

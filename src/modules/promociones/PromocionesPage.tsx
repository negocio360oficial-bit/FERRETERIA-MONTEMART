import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatDate, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Toggle, useToast } from '@/components/ui'
import { ProductPicker } from '@/modules/inventario/ProductPicker'
import { formatQty, usePriceLists } from '@/modules/inventario/api'
import { rpc } from '@/modules/pos/api'
import { todayIn } from '@/modules/finanzas/api'

type Promo = {
  id: string; product_id: string; name: string; price_list_position: number | null; min_qty: number; promo_price: number
  starts_on: string; ends_on: string; status: 'activo' | 'inactivo'
  products?: { code: string; name: string; product_units?: { code: string; allow_decimals: boolean } | null } | null
}

/** Promociones: precio especial por producto, lista, cantidad mínima y vigencia. El servidor las aplica al cobrar. */
export default function PromocionesPage() {
  const { companyId, money, can, timezone } = useActiveCompany()
  const today = todayIn(timezone)
  const [filter, setFilter] = useState('vigentes')
  const [edit, setEdit] = useState<Promo | 'new' | null>(null)
  const lists = usePriceLists(companyId)
  const q = useQuery({
    queryKey: ['promotions', companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from('promotions').select('*, products(code, name, product_units(code, allow_decimals))')
        .eq('company_id', companyId).order('ends_on', { ascending: false }).limit(500)
      if (error) throw error
      return data as Promo[]
    },
  })
  const state = (p: Promo) => p.status === 'inactivo' ? 'inactiva' : p.ends_on < today ? 'terminada' : p.starts_on > today ? 'programada' : 'vigente'
  const rows = (q.data ?? []).filter((p) => filter === '' || (filter === 'vigentes' ? ['vigente', 'programada'].includes(state(p)) : state(p) === filter))
  const listName = (pos: number | null) => pos == null ? 'Todas' : lists.data?.find((l) => l.position === pos)?.name ?? `Lista ${pos}`
  const canEdit = can('precios.modificar')

  return (
    <>
      <PageHeader title="Promoción de productos" subtitle="El punto de venta aplica automáticamente el mejor precio vigente"
        actions={canEdit && <Button icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>Nueva promoción</Button>} />
      <Card>
        <div className="mb-3"><Select aria-label="Filtro" className="max-w-56" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="vigentes">Vigentes y programadas</option><option value="terminada">Terminadas</option><option value="inactiva">Inactivas</option><option value="">Todas</option>
        </Select></div>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
          <DataTable rows={rows} rowKey={(r) => r.id} empty="No hay promociones"
            actions={canEdit ? (r) => <Button variant="ghost" className="min-h-8! py-1!" aria-label="Editar" icon={<Pencil className="size-4" />} onClick={() => setEdit(r)} /> : undefined}
            columns={[
              { key: 'p', header: 'Producto', cell: (r) => <><span className="font-mono text-xs text-slate-500">{r.products?.code}</span> {r.products?.name}</> },
              { key: 'n', header: 'Promoción', cell: (r) => r.name },
              { key: 'l', header: 'Lista', cell: (r) => listName(r.price_list_position) },
              { key: 'q', header: 'Desde cant.', cell: (r) => formatQty(r.min_qty) },
              { key: 'x', header: 'Precio promo', cell: (r) => <b className="text-red-700">{formatMoney(r.promo_price, money)}</b> },
              { key: 'v', header: 'Vigencia', cell: (r) => `${formatDate(r.starts_on)} – ${formatDate(r.ends_on)}` },
              { key: 's', header: 'Estado', cell: (r) => { const s = state(r); return <Badge tone={s === 'vigente' ? 'green' : s === 'programada' ? 'blue' : 'slate'}>{s}</Badge> } },
            ]} />
        )}
      </Card>
      {edit && <PromoModal promo={edit === 'new' ? null : edit} today={today} onClose={() => setEdit(null)} />}
    </>
  )
}

function PromoModal({ promo, today, onClose }: { promo: Promo | null; today: string; onClose: () => void }) {
  const { companyId } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const lists = usePriceLists(companyId)
  const [product, setProduct] = useState<{ id: string; code: string; name: string; allow_decimals: boolean } | null>(
    promo ? { id: promo.product_id, code: promo.products?.code ?? '', name: promo.products?.name ?? '', allow_decimals: promo.products?.product_units?.allow_decimals ?? false } : null)
  const [name, setName] = useState(promo?.name ?? '')
  const [list, setList] = useState(promo?.price_list_position == null ? '' : String(promo.price_list_position))
  const [minQty, setMinQty] = useState(String(promo?.min_qty ?? 1))
  const [price, setPrice] = useState(promo ? String(promo.promo_price) : '')
  const [from, setFrom] = useState(promo?.starts_on ?? today)
  const [to, setTo] = useState(promo?.ends_on ?? '')
  const [active, setActive] = useState(promo ? promo.status === 'activo' : true)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!product) return setErr('Seleccione el producto')
    if (name.trim().length < 2) return setErr('Indique el nombre de la promoción')
    if (!price || Number(price.replace(',', '.')) < 0) return setErr('Indique el precio promocional')
    if (!from || !to || to < from) return setErr('Revise las fechas de la promoción')
    setBusy(true); setErr(null)
    try {
      await rpc('save_promotion', {
        p_company: companyId,
        p: { id: promo?.id ?? null, product_id: product.id, name: name.trim(), price_list_position: list === '' ? null : Number(list),
          min_qty: Number(minQty.replace(',', '.')), promo_price: Number(price.replace(',', '.')), starts_on: from, ends_on: to, status: active ? 'activo' : 'inactivo' },
      })
      toast.success('Promoción guardada')
      void qc.invalidateQueries({ queryKey: ['promotions'] }); void qc.invalidateQueries({ queryKey: ['active_promotions'] })
      onClose()
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open size="lg" title={promo ? 'Editar promoción' : 'Nueva promoción'} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={() => void save()}>Guardar</Button></>}>
      <div className="flex flex-col gap-3">
        <ErrorBox error={err} />
        {product
          ? <div className="flex items-center justify-between rounded bg-slate-100 p-2 text-sm"><span><span className="font-mono text-xs">{product.code}</span> {product.name}</span>
              {!promo && <Button variant="ghost" onClick={() => setProduct(null)}>Cambiar</Button>}</div>
          : <ProductPicker companyId={companyId} autoFocus onPick={(p) => { setProduct(p); if (!name) setName(`Oferta ${p.name}`.slice(0, 80)) }} />}
        <Field label="Nombre de la promoción">{(i) => <Input id={i} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Field label="Precio promocional">{(i) => <Input id={i} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />}</Field>
          <Field label="Desde cantidad">{(i) => <Input id={i} inputMode="decimal" value={minQty} onChange={(e) => setMinQty(e.target.value)} />}</Field>
          <Field label="Lista de precios">{(i) => (
            <Select id={i} value={list} onChange={(e) => setList(e.target.value)}>
              <option value="">Todas</option>
              {lists.data?.map((l) => <option key={l.id} value={l.position}>{l.name}</option>)}
            </Select>
          )}</Field>
          <Field label="Inicia">{(i) => <Input id={i} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="Termina">{(i) => <Input id={i} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />}</Field>
        </div>
        <Toggle checked={active} onChange={setActive} label="Promoción activa" />
        <p className="text-xs text-slate-500">El precio debe ser menor que el de la lista. Si hay varias promociones vigentes, se cobra la más baja.</p>
      </div>
    </Modal>
  )
}

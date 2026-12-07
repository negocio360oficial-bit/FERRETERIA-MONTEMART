import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { Badge, Button, Card, cx, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge, Toggle, useToast } from '@/components/ui'
import { useBrands, useCategories, usePriceLists, useTaxRates, useUnits } from '@/modules/inventario/api'

type Tab = 'categorias' | 'marcas' | 'unidades' | 'impuestos' | 'listas'
const TABS: Array<[Tab, string]> = [['categorias', 'Categorías'], ['marcas', 'Marcas'], ['unidades', 'Unidades de medida'], ['impuestos', 'Impuestos'], ['listas', 'Listas de precios']]
const TABLE: Record<Tab, string> = { categorias: 'product_categories', marcas: 'product_brands', unidades: 'product_units', impuestos: 'tax_rates', listas: 'price_lists' }

type Row = { id?: string; name: string; status?: string; code?: string; allow_decimals?: boolean; rate?: string; kind?: string; is_default?: boolean; parent_id?: string; position?: number }

export default function CatalogosPage() {
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find(([t]) => t === params.get('tab'))?.[0] ?? 'categorias') as Tab
  const { companyId, can } = useActiveCompany()
  const admin = can('productos.editar')
  const qc = useQueryClient()
  const toast = useToast()
  const cats = useCategories(companyId), brands = useBrands(companyId), units = useUnits(companyId), taxes = useTaxRates(companyId), lists = usePriceLists(companyId)
  const [form, setForm] = useState<Row | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const source = { categorias: cats, marcas: brands, unidades: units, impuestos: taxes, listas: lists }[tab]
  const invalidate = () => qc.invalidateQueries({ queryKey: [TABLE[tab], companyId] })

  const save = useMutation({
    mutationFn: async (r: Row) => {
      if (r.name.trim().length < 1) throw new Error('El nombre es obligatorio')
      let row: Record<string, unknown> = { name: r.name.trim() }
      if (tab === 'categorias') row.parent_id = r.parent_id || null
      if (tab === 'unidades') {
        const code = (r.code ?? '').trim().toUpperCase()
        if (!/^[A-Z0-9]{1,10}$/.test(code)) throw new Error('Código de unidad: letras y números, máximo 10')
        row = { ...row, code, allow_decimals: !!r.allow_decimals }
      }
      if (tab === 'impuestos') {
        const rate = Number((r.rate ?? '').replace(',', '.'))
        if (Number.isNaN(rate) || rate < 0 || rate > 100) throw new Error('Tasa no válida (0 a 100)')
        row = { ...row, rate, kind: r.kind ?? 'iva' }
        if (r.is_default) {
          const cur = taxes.data?.find((t) => t.is_default && t.id !== r.id)
          if (cur) { const { error } = await supabase.from('tax_rates').update({ is_default: false }).eq('id', cur.id).select('id').single(); if (error) throw error }
        }
        row.is_default = !!r.is_default
      }
      const res = r.id
        ? await supabase.from(TABLE[tab]).update(row).eq('id', r.id).select('id').single()
        : await supabase.from(TABLE[tab]).insert({ ...row, company_id: companyId }).select('id').single()
      if (res.error) throw res.error
    },
    onSuccess: async () => { toast.success('Guardado'); setForm(null); await invalidate() },
    onError: (e) => setErr(friendlyError(e)),
  })
  const toggle = useMutation({
    mutationFn: async (r: { id: string; status: string }) => {
      const { error } = await supabase.from(TABLE[tab]).update({ status: r.status === 'activo' ? 'inactivo' : 'activo' }).eq('id', r.id).select('id').single()
      if (error) throw error
    },
    onSuccess: async () => { toast.success('Estado actualizado'); await invalidate() },
    onError: (e) => toast.error(friendlyError(e)),
  })

  const open = (r: Row) => { setErr(null); setForm(r) }
  const actions = admin ? (r: { id: string; status: string } & Record<string, unknown>) => (
    <div className="flex justify-end gap-1">
      <Button variant="ghost" onClick={() => open({ ...r, name: String(r.name), rate: r.rate != null ? String(r.rate) : undefined, parent_id: (r.parent_id as string) ?? '' } as Row)}>Editar</Button>
      {!(tab === 'listas' && r.position === 1) && <Button variant="ghost" onClick={() => toggle.mutate(r)}>{r.status === 'activo' ? 'Desactivar' : 'Activar'}</Button>}
    </div>
  ) : undefined

  return (
    <>
      <PageHeader title="Catálogos de productos" subtitle="Categorías, marcas, unidades, impuestos y listas de precios"
        actions={admin && tab !== 'listas' && <Button icon={<Plus className="size-4" />} onClick={() => open({ name: '', kind: 'iva', rate: '15' })}>Agregar</Button>} />
      <div className="mb-3 flex flex-wrap gap-1 border-b border-slate-300">
        {TABS.map(([t, label]) => (
          <button key={t} onClick={() => setParams({ tab: t })}
            className={cx('rounded-t-md border border-b-0 px-3 py-2 text-sm', t === tab ? 'border-slate-300 bg-white font-semibold text-blue-700' : 'border-transparent text-slate-600 hover:bg-white/60')}>{label}</button>
        ))}
      </div>
      <Card>
        {source.isLoading ? <Spinner /> : source.error ? <ErrorBox error={friendlyError(source.error)} /> : (
          <>
            {tab === 'categorias' && <DataTable rows={cats.data ?? []} rowKey={(r) => r.id} actions={actions as never} columns={[
              { key: 'n', header: 'Nombre', cell: (r) => r.name },
              { key: 'p', header: 'Categoría superior', cell: (r) => cats.data?.find((c) => c.id === r.parent_id)?.name ?? '—' },
              { key: 's', header: 'Estado', cell: (r) => <StatusBadge status={r.status} /> },
            ]} />}
            {tab === 'marcas' && <DataTable rows={brands.data ?? []} rowKey={(r) => r.id} actions={actions as never} empty="Sin marcas registradas" columns={[
              { key: 'n', header: 'Marca', cell: (r) => r.name },
              { key: 's', header: 'Estado', cell: (r) => <StatusBadge status={r.status} /> },
            ]} />}
            {tab === 'unidades' && <DataTable rows={units.data ?? []} rowKey={(r) => r.id} actions={actions as never} columns={[
              { key: 'c', header: 'Clave', cell: (r) => <span className="font-mono">{r.code}</span> },
              { key: 'n', header: 'Nombre', cell: (r) => r.name },
              { key: 'd', header: 'Decimales', cell: (r) => (r.allow_decimals ? 'Sí (granel)' : 'No') },
              { key: 's', header: 'Estado', cell: (r) => <StatusBadge status={r.status} /> },
            ]} />}
            {tab === 'impuestos' && <DataTable rows={taxes.data ?? []} rowKey={(r) => r.id} actions={actions as never} columns={[
              { key: 'n', header: 'Nombre', cell: (r) => <span className="flex items-center gap-2">{r.name}{r.is_default && <Badge tone="blue">Predeterminado</Badge>}</span> },
              { key: 'r', header: 'Tasa', cell: (r) => `${Number(r.rate)} %` },
              { key: 'k', header: 'Tipo', cell: (r) => r.kind },
              { key: 's', header: 'Estado', cell: (r) => <StatusBadge status={r.status} /> },
            ]} />}
            {tab === 'listas' && <>
              <p className="mb-2 text-sm text-slate-500">Hay 5 listas de precio fijas. Puede renombrarlas y activarlas; la lista 1 siempre está activa y es el precio de venta normal.</p>
              <DataTable rows={lists.data ?? []} rowKey={(r) => r.id} actions={actions as never} columns={[
                { key: 'p', header: 'N.º', cell: (r) => r.position },
                { key: 'n', header: 'Nombre', cell: (r) => r.name },
                { key: 's', header: 'Estado', cell: (r) => <StatusBadge status={r.status} /> },
              ]} />
            </>}
          </>
        )}
      </Card>

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Editar' : 'Agregar'}
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>Cancelar</Button><Button form="cat-form" type="submit" loading={save.isPending}>Guardar</Button></>}>
        {form && (
          <form id="cat-form" className="flex flex-col gap-3" onSubmit={(e: FormEvent) => { e.preventDefault(); setErr(null); save.mutate(form) }}>
            {tab === 'unidades' && <Field label="Clave (ej. UND, KG)">{(i) => <Input id={i} required maxLength={10} value={form.code ?? ''} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />}</Field>}
            <Field label="Nombre">{(i) => <Input id={i} required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
            {tab === 'categorias' && <Field label="Categoría superior (opcional)">{(i) => (
              <Select id={i} value={form.parent_id ?? ''} onChange={(e) => setForm({ ...form, parent_id: e.target.value })}>
                <option value="">Ninguna (categoría principal)</option>
                {cats.data?.filter((c) => c.id !== form.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            )}</Field>}
            {tab === 'unidades' && <Toggle label="Admite cantidades con decimales (venta a granel)" checked={!!form.allow_decimals} onChange={(v) => setForm({ ...form, allow_decimals: v })} />}
            {tab === 'impuestos' && <>
              <Field label="Tasa (%)">{(i) => <Input id={i} required inputMode="decimal" value={form.rate ?? ''} onChange={(e) => setForm({ ...form, rate: e.target.value })} />}</Field>
              <Field label="Tipo">{(i) => (
                <Select id={i} value={form.kind ?? 'iva'} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                  <option value="iva">IVA</option><option value="exento">Exento</option><option value="otro">Otro</option>
                </Select>
              )}</Field>
              <Toggle label="Impuesto predeterminado para productos nuevos" checked={!!form.is_default} onChange={(v) => setForm({ ...form, is_default: v })} />
            </>}
            <ErrorBox error={err} />
          </form>
        )}
      </Modal>
    </>
  )
}

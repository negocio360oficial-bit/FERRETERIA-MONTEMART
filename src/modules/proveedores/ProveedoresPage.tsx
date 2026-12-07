import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Search } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Spinner, StatusBadge, Textarea, useToast } from '@/components/ui'
import { useSuppliers, type Supplier } from '@/modules/inventario/api'

type Form = Omit<Supplier, 'id' | 'status' | 'payment_terms_days'> & { id?: string; payment_terms_days: string }
const blank: Form = { code: '', trade_name: '', legal_name: '', tax_id: '', phone: '', email: '', address: '', contact_name: '', payment_terms_days: '0', notes: '' }
const nz = (s: string | null) => (s && s.trim() !== '' ? s.trim() : null)

export default function ProveedoresPage() {
  const { companyId, can } = useActiveCompany()
  const admin = can('proveedores.administrar')
  const qc = useQueryClient()
  const toast = useToast()
  const list = useSuppliers(companyId)
  const [q, setQ] = useState('')
  const [form, setForm] = useState<Form | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (list.data ?? []).filter((s) => !t || [s.trade_name, s.legal_name, s.tax_id, s.code, s.contact_name, s.phone].some((v) => v?.toLowerCase().includes(t)))
  }, [list.data, q])

  const save = useMutation({
    mutationFn: async (f: Form) => {
      if (f.trade_name.trim().length < 2) throw new Error('El nombre comercial es obligatorio')
      if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) throw new Error('Correo no válido')
      const days = Number(f.payment_terms_days || 0)
      if (!Number.isInteger(days) || days < 0 || days > 365) throw new Error('Días de crédito: número entero de 0 a 365')
      const row = {
        code: nz(f.code), trade_name: f.trade_name.trim(), legal_name: nz(f.legal_name), tax_id: nz(f.tax_id), phone: nz(f.phone),
        email: nz(f.email), address: nz(f.address), contact_name: nz(f.contact_name), payment_terms_days: days, notes: nz(f.notes),
      }
      const res = f.id
        ? await supabase.from('suppliers').update(row).eq('id', f.id).select('id').single()
        : await supabase.from('suppliers').insert({ ...row, company_id: companyId }).select('id').single()
      if (res.error) throw res.error
    },
    onSuccess: async () => { toast.success('Proveedor guardado'); setForm(null); await qc.invalidateQueries({ queryKey: ['suppliers', companyId] }) },
    onError: (e) => setErr(friendlyError(e)),
  })
  const toggle = useMutation({
    mutationFn: async (s: Supplier) => {
      const { error } = await supabase.from('suppliers').update({ status: s.status === 'activo' ? 'inactivo' : 'activo' }).eq('id', s.id).select('id').single()
      if (error) throw error
    },
    onSuccess: async () => { toast.success('Estado actualizado'); await qc.invalidateQueries({ queryKey: ['suppliers', companyId] }) },
    onError: (e) => toast.error(friendlyError(e)),
  })

  const field = (k: keyof Form, label: string, props: Record<string, unknown> = {}) => (
    <Field label={label}>{(i) => <Input id={i} value={String(form?.[k] ?? '')} onChange={(e) => setForm({ ...form!, [k]: e.target.value })} {...props} />}</Field>
  )

  return (
    <>
      <PageHeader title="Proveedores" subtitle="Directorio de proveedores de la empresa"
        actions={admin && <Button icon={<Plus className="size-4" />} onClick={() => { setErr(null); setForm({ ...blank }) }}>Nuevo proveedor</Button>} />
      <Card>
        <div className="relative mb-3 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" />
          <Input className="pl-9" placeholder="Buscar por nombre, RUC, contacto…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar proveedor" />
        </div>
        {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={friendlyError(list.error)} /> : (
          <DataTable rows={rows} rowKey={(r) => r.id} empty="Sin proveedores registrados"
            columns={[
              { key: 'c', header: 'Clave', cell: (r) => r.code ?? '—', hideOnCard: true },
              { key: 'n', header: 'Proveedor', cell: (r) => <span><b>{r.trade_name}</b>{r.legal_name && <span className="block text-xs text-slate-500">{r.legal_name}</span>}</span> },
              { key: 'ruc', header: 'RUC', cell: (r) => r.tax_id ?? '—' },
              { key: 'ct', header: 'Contacto', cell: (r) => [r.contact_name, r.phone].filter(Boolean).join(' · ') || '—' },
              { key: 'd', header: 'Crédito', cell: (r) => (r.payment_terms_days ? `${r.payment_terms_days} días` : 'Contado'), hideOnCard: true },
              { key: 's', header: 'Estado', cell: (r) => <StatusBadge status={r.status} /> },
            ]}
            actions={admin ? (r) => (
              <div className="flex justify-end gap-1">
                <Button variant="ghost" onClick={() => { setErr(null); setForm({ ...r, payment_terms_days: String(r.payment_terms_days) }) }}>Editar</Button>
                <Button variant="ghost" onClick={() => toggle.mutate(r)}>{r.status === 'activo' ? 'Desactivar' : 'Activar'}</Button>
              </div>
            ) : undefined} />
        )}
      </Card>
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Editar proveedor' : 'Nuevo proveedor'} size="lg"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>Cancelar</Button><Button form="sup-form" type="submit" loading={save.isPending}>Guardar</Button></>}>
        {form && (
          <form id="sup-form" className="grid gap-3 sm:grid-cols-2" onSubmit={(e: FormEvent) => { e.preventDefault(); setErr(null); save.mutate(form) }}>
            {field('trade_name', 'Nombre comercial *', { required: true, maxLength: 150 })}
            {field('code', 'Clave interna', { maxLength: 20 })}
            {field('legal_name', 'Razón social')}
            {field('tax_id', 'RUC / Cédula')}
            {field('contact_name', 'Persona de contacto')}
            {field('phone', 'Teléfono', { type: 'tel' })}
            {field('email', 'Correo', { type: 'email' })}
            {field('payment_terms_days', 'Días de crédito', { inputMode: 'numeric' })}
            <Field label="Dirección" className="sm:col-span-2">{(i) => <Input id={i} value={form.address ?? ''} onChange={(e) => setForm({ ...form, address: e.target.value })} />}</Field>
            <Field label="Notas" className="sm:col-span-2">{(i) => <Textarea id={i} value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />}</Field>
            <div className="sm:col-span-2"><ErrorBox error={err} /></div>
          </form>
        )}
      </Modal>
    </>
  )
}

import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Spinner, StatusBadge, Textarea, useConfirm, useToast } from '@/components/ui'
import { CODE_RE, useBranches, type Branch } from './api'

type Form = { id?: string; code: string; name: string; address: string; phone: string }
const empty: Form = { code: '', name: '', address: '', phone: '' }

export default function SucursalesPage() {
  const { companyId, can, refresh } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const q = useBranches(companyId)
  const [form, setForm] = useState<Form | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const admin = can('sucursales.administrar')

  const done = async (msg: string) => {
    toast.success(msg)
    setForm(null)
    await qc.invalidateQueries({ queryKey: ['branches', companyId] })
    await refresh()
  }

  const save = useMutation({
    mutationFn: async (f: Form) => {
      if (!CODE_RE.test(f.code)) throw new Error('Código: solo letras, números, guion y guion bajo (máx. 20)')
      if (f.name.trim().length < 2) throw new Error('El nombre es obligatorio')
      const row = { code: f.code.toUpperCase(), name: f.name.trim(), address: f.address || null, phone: f.phone || null }
      const res = f.id
        ? await supabase.from('branches').update(row).eq('id', f.id).select('id').single()
        : await supabase.from('branches').insert({ ...row, company_id: companyId }).select('id').single()
      if (res.error) throw res.error
    },
    onSuccess: () => done('Sucursal guardada'),
    onError: (e) => setErr(friendlyError(e)),
  })

  const toggle = useMutation({
    mutationFn: async (b: Branch) => {
      const { error } = await supabase.from('branches').update({ status: b.status === 'activo' ? 'inactivo' : 'activo' }).eq('id', b.id).select('id').single()
      if (error) throw error
    },
    onSuccess: () => done('Estado actualizado'),
    onError: (e) => toast.error(friendlyError(e)),
  })

  async function askToggle(b: Branch) {
    if (b.is_main && b.status === 'activo') return toast.warning('La sucursal matriz no se puede desactivar')
    const ok = await confirm({
      title: b.status === 'activo' ? 'Desactivar sucursal' : 'Activar sucursal',
      message: b.status === 'activo' ? `"${b.name}" dejará de estar disponible para operar. Su historial se conserva.` : `¿Reactivar "${b.name}"?`,
      danger: b.status === 'activo',
    })
    if (ok) toggle.mutate(b)
  }

  return (
    <>
      <PageHeader title="Sucursales" subtitle="Puntos de operación de la empresa"
        actions={admin && <Button icon={<Plus className="size-4" />} onClick={() => { setErr(null); setForm(empty) }}>Nueva sucursal</Button>} />
      <Card>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
          <DataTable rows={q.data ?? []} rowKey={(r) => r.id}
            columns={[
              { key: 'code', header: 'Código', cell: (r) => <span className="font-mono">{r.code}</span> },
              { key: 'name', header: 'Nombre', cell: (r) => <>{r.name} {r.is_main && <Badge tone="blue">Matriz</Badge>}</> },
              { key: 'phone', header: 'Teléfono', cell: (r) => r.phone ?? '—' },
              { key: 'status', header: 'Estado', cell: (r) => <StatusBadge status={r.status} /> },
            ]}
            actions={admin ? (r) => (
              <div className="flex justify-end gap-1">
                <Button variant="ghost" onClick={() => { setErr(null); setForm({ id: r.id, code: r.code, name: r.name, address: r.address ?? '', phone: r.phone ?? '' }) }}>Editar</Button>
                <Button variant="ghost" onClick={() => askToggle(r)}>{r.status === 'activo' ? 'Desactivar' : 'Activar'}</Button>
              </div>
            ) : undefined}
          />
        )}
      </Card>
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Editar sucursal' : 'Nueva sucursal'}
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>Cancelar</Button><Button form="branch-form" type="submit" loading={save.isPending}>Guardar</Button></>}>
        {form && (
          <form id="branch-form" className="grid gap-3 sm:grid-cols-2" onSubmit={(e: FormEvent) => { e.preventDefault(); setErr(null); save.mutate(form) }}>
            <Field label="Código" hint="Ej. NORTE, SUC02">{(id) => <Input id={id} required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />}</Field>
            <Field label="Nombre">{(id) => <Input id={id} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
            <Field label="Teléfono">{(id) => <Input id={id} type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}</Field>
            <Field label="Dirección" className="sm:col-span-2">{(id) => <Textarea id={id} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />}</Field>
            {!form.id && <p className="text-xs text-slate-500 sm:col-span-2">Se creará automáticamente la numeración de documentos (tickets, facturas, cotizaciones…) para esta sucursal.</p>}
            <div className="sm:col-span-2"><ErrorBox error={err} /></div>
          </form>
        )}
      </Modal>
    </>
  )
}

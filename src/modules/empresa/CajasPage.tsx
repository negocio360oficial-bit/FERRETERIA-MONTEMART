import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge, useToast } from '@/components/ui'
import { CODE_RE, useBranches, type Register } from './api'

type Form = { id?: string; code: string; name: string; branch_id: string }

export default function CajasPage() {
  const { companyId, can, branch } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const branches = useBranches(companyId)
  const admin = can('cajas.administrar')
  const [form, setForm] = useState<Form | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const q = useQuery({
    queryKey: ['registers', companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from('registers').select('*').eq('company_id', companyId).order('code')
      if (error) throw error
      return data as Register[]
    },
  })
  const invalidate = () => qc.invalidateQueries({ queryKey: ['registers', companyId] })

  const save = useMutation({
    mutationFn: async (f: Form) => {
      if (!CODE_RE.test(f.code)) throw new Error('Código no válido (letras, números, guion; máx. 20)')
      if (!f.branch_id) throw new Error('Seleccione la sucursal')
      const row = { code: f.code.toUpperCase(), name: f.name.trim(), branch_id: f.branch_id }
      const res = f.id
        ? await supabase.from('registers').update(row).eq('id', f.id).select('id').single()
        : await supabase.from('registers').insert({ ...row, company_id: companyId }).select('id').single()
      if (res.error) throw res.error
    },
    onSuccess: async () => { toast.success('Caja guardada'); setForm(null); await invalidate() },
    onError: (e) => setErr(friendlyError(e)),
  })
  const toggle = useMutation({
    mutationFn: async (r: Register) => {
      const { error } = await supabase.from('registers').update({ status: r.status === 'activo' ? 'inactivo' : 'activo' }).eq('id', r.id).select('id').single()
      if (error) throw error
    },
    onSuccess: async () => { toast.success('Estado actualizado'); await invalidate() },
    onError: (e) => toast.error(friendlyError(e)),
  })

  return (
    <>
      <PageHeader title="Cajas" subtitle="Cajas registradoras por sucursal. Los turnos se habilitan en la Fase 3."
        actions={admin && <Button icon={<Plus className="size-4" />} onClick={() => { setErr(null); setForm({ code: '', name: '', branch_id: branch?.id ?? '' }) }}>Nueva caja</Button>} />
      <Card>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
          <DataTable rows={q.data ?? []} rowKey={(r) => r.id}
            columns={[
              { key: 'code', header: 'Clave', cell: (r) => <span className="font-mono">{r.code}</span> },
              { key: 'name', header: 'Nombre', cell: (r) => r.name },
              { key: 'branch', header: 'Sucursal', cell: (r) => branches.data?.find((b) => b.id === r.branch_id)?.name ?? '—' },
              { key: 'status', header: 'Estado', cell: (r) => <StatusBadge status={r.status} /> },
            ]}
            actions={admin ? (r) => (
              <div className="flex justify-end gap-1">
                <Button variant="ghost" onClick={() => { setErr(null); setForm({ id: r.id, code: r.code, name: r.name, branch_id: r.branch_id }) }}>Editar</Button>
                <Button variant="ghost" onClick={() => toggle.mutate(r)}>{r.status === 'activo' ? 'Desactivar' : 'Activar'}</Button>
              </div>
            ) : undefined}
          />
        )}
      </Card>
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Editar caja' : 'Nueva caja'}
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>Cancelar</Button><Button form="reg-form" type="submit" loading={save.isPending}>Guardar</Button></>}>
        {form && (
          <form id="reg-form" className="flex flex-col gap-3" onSubmit={(e: FormEvent) => { e.preventDefault(); setErr(null); save.mutate(form) }}>
            <Field label="Sucursal">{(id) => (
              <Select id={id} required value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })}>
                <option value="">Seleccione…</option>
                {branches.data?.filter((b) => b.status === 'activo').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            )}</Field>
            <Field label="Clave" hint="Ej. CAJA2">{(id) => <Input id={id} required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />}</Field>
            <Field label="Nombre">{(id) => <Input id={id} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
            <ErrorBox error={err} />
          </form>
        )}
      </Modal>
    </>
  )
}

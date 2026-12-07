import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge, Textarea, useToast } from '@/components/ui'
import { useBranches, type Department } from './api'

type Form = { id?: string; name: string; description: string; branch_id: string }

export default function DepartamentosPage() {
  const { companyId, can } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const branches = useBranches(companyId)
  const admin = can('departamentos.administrar')
  const [form, setForm] = useState<Form | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const q = useQuery({
    queryKey: ['departments', companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from('departments').select('*').eq('company_id', companyId).order('name')
      if (error) throw error
      return data as Department[]
    },
  })
  const branchName = (id: string | null) => (id ? branches.data?.find((b) => b.id === id)?.name ?? '—' : 'Todas')
  const invalidate = () => qc.invalidateQueries({ queryKey: ['departments', companyId] })

  const save = useMutation({
    mutationFn: async (f: Form) => {
      if (f.name.trim().length < 2) throw new Error('El nombre es obligatorio')
      const row = { name: f.name.trim(), description: f.description || null, branch_id: f.branch_id || null }
      const res = f.id
        ? await supabase.from('departments').update(row).eq('id', f.id).select('id').single()
        : await supabase.from('departments').insert({ ...row, company_id: companyId }).select('id').single()
      if (res.error) throw res.error
    },
    onSuccess: async () => { toast.success('Departamento guardado'); setForm(null); await invalidate() },
    onError: (e) => setErr(friendlyError(e)),
  })
  const toggle = useMutation({
    mutationFn: async (d: Department) => {
      const { error } = await supabase.from('departments').update({ status: d.status === 'activo' ? 'inactivo' : 'activo' }).eq('id', d.id).select('id').single()
      if (error) throw error
    },
    onSuccess: async () => { toast.success('Estado actualizado'); await invalidate() },
    onError: (e) => toast.error(friendlyError(e)),
  })

  return (
    <>
      <PageHeader title="Departamentos" subtitle="Áreas para clasificar productos y movimientos"
        actions={admin && <Button icon={<Plus className="size-4" />} onClick={() => { setErr(null); setForm({ name: '', description: '', branch_id: '' }) }}>Nuevo departamento</Button>} />
      <Card>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
          <DataTable rows={q.data ?? []} rowKey={(r) => r.id}
            columns={[
              { key: 'name', header: 'Nombre', cell: (r) => r.name },
              { key: 'branch', header: 'Sucursal', cell: (r) => branchName(r.branch_id) },
              { key: 'desc', header: 'Descripción', cell: (r) => r.description ?? '—', hideOnCard: true },
              { key: 'status', header: 'Estado', cell: (r) => <StatusBadge status={r.status} /> },
            ]}
            actions={admin ? (r) => (
              <div className="flex justify-end gap-1">
                <Button variant="ghost" onClick={() => { setErr(null); setForm({ id: r.id, name: r.name, description: r.description ?? '', branch_id: r.branch_id ?? '' }) }}>Editar</Button>
                <Button variant="ghost" onClick={() => toggle.mutate(r)}>{r.status === 'activo' ? 'Desactivar' : 'Activar'}</Button>
              </div>
            ) : undefined}
          />
        )}
      </Card>
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Editar departamento' : 'Nuevo departamento'}
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>Cancelar</Button><Button form="dep-form" type="submit" loading={save.isPending}>Guardar</Button></>}>
        {form && (
          <form id="dep-form" className="flex flex-col gap-3" onSubmit={(e: FormEvent) => { e.preventDefault(); setErr(null); save.mutate(form) }}>
            <Field label="Nombre">{(id) => <Input id={id} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
            <Field label="Sucursal">{(id) => (
              <Select id={id} value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })}>
                <option value="">Todas las sucursales</option>
                {branches.data?.filter((b) => b.status === 'activo').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            )}</Field>
            <Field label="Descripción">{(id) => <Textarea id={id} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />}</Field>
            <ErrorBox error={err} />
          </form>
        )}
      </Modal>
    </>
  )
}

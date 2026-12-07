import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { assertRpcOk, friendlyError } from '@/lib/errors'
import { Badge, Button, Card, ErrorBox, Field, Input, Modal, PageHeader, Spinner, Textarea, cx, useToast } from '@/components/ui'
import { MODULE_LABELS, usePermissionsCatalog, useRoles, type Role } from './api'

export default function RolesPage() {
  const { companyId, can, permissions: mine } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const roles = useRoles(companyId)
  const catalog = usePermissionsCatalog()
  const admin = can('roles.administrar')
  const [selected, setSelected] = useState<Role | null>(null)
  const [draft, setDraft] = useState<Set<string>>(new Set())
  const [newRole, setNewRole] = useState<{ name: string; code: string; description: string } | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => { if (!selected && roles.data?.length) setSelected(roles.data[0]) }, [roles.data, selected])

  const rolePerms = useQuery({
    queryKey: ['role_permissions', selected?.id],
    enabled: !!selected,
    queryFn: async () => {
      const { data, error } = await supabase.from('role_permissions').select('permission_code').eq('role_id', selected!.id)
      if (error) throw error
      return new Set(data.map((d) => d.permission_code as string))
    },
  })
  useEffect(() => { if (rolePerms.data) setDraft(new Set(rolePerms.data)) }, [rolePerms.data])

  const grouped = useMemo(() => {
    const g = new Map<string, NonNullable<typeof catalog.data>>()
    for (const p of catalog.data ?? []) g.set(p.module, [...(g.get(p.module) ?? []), p])
    return [...g.entries()]
  }, [catalog.data])

  const isSuper = selected?.code === 'superadmin'
  const dirty = rolePerms.data && (draft.size !== rolePerms.data.size || [...draft].some((c) => !rolePerms.data!.has(c)))

  const save = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('set_role_permissions', { p_role_id: selected!.id, p_codes: [...draft] })
      if (error) throw error
      assertRpcOk(data)
    },
    onSuccess: async () => { toast.success('Permisos actualizados'); await qc.invalidateQueries({ queryKey: ['role_permissions', selected?.id] }); await qc.invalidateQueries({ queryKey: ['my_permissions'] }) },
    onError: (e) => toast.error(friendlyError(e)),
  })

  const createRole = useMutation({
    mutationFn: async (r: { name: string; code: string; description: string }) => {
      const code = r.code.trim().toLowerCase()
      if (!/^[a-z0-9_]{2,40}$/.test(code)) throw new Error('Código: minúsculas, números y guion bajo')
      const { data, error } = await supabase.from('roles').insert({ company_id: companyId, code, name: r.name.trim(), description: r.description || null }).select('id,code,name,description,is_system').single()
      if (error) throw error
      return data as Role
    },
    onSuccess: async (r) => { toast.success('Rol creado'); setNewRole(null); await qc.invalidateQueries({ queryKey: ['roles', companyId] }); setSelected(r) },
    onError: (e) => setErr(friendlyError(e)),
  })

  if (roles.isLoading || catalog.isLoading) return <Spinner />
  return (
    <>
      <PageHeader title="Roles y permisos" subtitle="Defina qué puede hacer cada rol. Los cambios se validan en el servidor y quedan en la bitácora."
        actions={admin && <Button icon={<Plus className="size-4" />} onClick={() => { setErr(null); setNewRole({ name: '', code: '', description: '' }) }}>Nuevo rol</Button>} />
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card title="Roles">
          <ul className="flex gap-2 overflow-x-auto lg:flex-col">
            {roles.data?.map((r) => (
              <li key={r.id}>
                <button onClick={() => setSelected(r)} className={cx('w-full whitespace-nowrap rounded-md px-3 py-2 text-left text-sm',
                  selected?.id === r.id ? 'bg-brand-700 text-white' : 'hover:bg-slate-100')}>
                  {r.name}
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card title={<span className="flex items-center gap-2">{selected?.name} {selected?.is_system && <Badge>Sistema</Badge>}</span>}
          actions={admin && !isSuper && <Button disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Guardar permisos</Button>}>
          {selected?.description && <p className="mb-3 text-sm text-slate-500">{selected.description}</p>}
          {isSuper && <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">El Superadministrador tiene siempre todos los permisos.</p>}
          {rolePerms.isLoading ? <Spinner /> : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {grouped.map(([mod, perms]) => (
                <fieldset key={mod} className="rounded-lg border border-slate-200 p-3">
                  <legend className="px-1 text-sm font-semibold">{MODULE_LABELS[mod] ?? mod}</legend>
                  {perms.map((p) => {
                    const checked = isSuper || draft.has(p.code)
                    const locked = !admin || isSuper || (!mine.has(p.code))
                    return (
                      <label key={p.code} className={cx('flex items-start gap-2 py-1 text-sm', locked && 'opacity-70')} title={p.code}>
                        <input type="checkbox" className="mt-0.5 size-4" checked={checked} disabled={locked}
                          onChange={(e) => { const n = new Set(draft); if (e.target.checked) n.add(p.code); else n.delete(p.code); setDraft(n) }} />
                        {p.description}
                      </label>
                    )
                  })}
                </fieldset>
              ))}
            </div>
          )}
        </Card>
      </div>
      <Modal open={!!newRole} onClose={() => setNewRole(null)} title="Nuevo rol"
        footer={<><Button variant="secondary" onClick={() => setNewRole(null)}>Cancelar</Button><Button form="role-form" type="submit" loading={createRole.isPending}>Crear</Button></>}>
        {newRole && (
          <form id="role-form" className="flex flex-col gap-3" onSubmit={(e: FormEvent) => { e.preventDefault(); setErr(null); createRole.mutate(newRole) }}>
            <Field label="Nombre">{(id) => <Input id={id} required value={newRole.name} onChange={(e) => setNewRole({ ...newRole, name: e.target.value })} />}</Field>
            <Field label="Código interno" hint="Ej. bodeguero">{(id) => <Input id={id} required value={newRole.code} onChange={(e) => setNewRole({ ...newRole, code: e.target.value })} />}</Field>
            <Field label="Descripción">{(id) => <Textarea id={id} value={newRole.description} onChange={(e) => setNewRole({ ...newRole, description: e.target.value })} />}</Field>
            <ErrorBox error={err} />
          </form>
        )}
      </Modal>
    </>
  )
}

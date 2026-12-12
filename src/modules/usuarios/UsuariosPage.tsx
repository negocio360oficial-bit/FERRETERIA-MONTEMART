import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { KeyRound, UserPlus } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { useAuth } from '@/auth/AuthProvider'
import { supabase } from '@/lib/supabase'
import { assertRpcOk, friendlyError } from '@/lib/errors'
import { displayLogin, isUsernameAccount, loginToEmail, USERNAME_RE } from '@/lib/usuario'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge, Toggle, useToast } from '@/components/ui'
import { useBranches } from '../empresa/api'
import { useMembers, useRoles, type Member } from './api'

type Access = { role_id: string; all_branches: boolean; branch_ids: string[] }
type NewUser = Access & { email: string; full_name: string; password: string; mode: 'username' | 'password' | 'invite' }
type EditUser = Access & { member: Member; status: string }

function BranchPicker({ value, onChange, branches }: { value: Access; onChange: (a: Access) => void; branches: { id: string; name: string }[] }) {
  return (
    <div className="flex flex-col gap-2">
      <Toggle label="Acceso a todas las sucursales" checked={value.all_branches} onChange={(v) => onChange({ ...value, all_branches: v })} />
      {!value.all_branches && (
        <div className="grid gap-1 rounded-lg border border-slate-200 p-2 sm:grid-cols-2">
          {branches.map((b) => (
            <label key={b.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" checked={value.branch_ids.includes(b.id)}
                onChange={(e) => onChange({ ...value, branch_ids: e.target.checked ? [...value.branch_ids, b.id] : value.branch_ids.filter((x) => x !== b.id) })} />
              {b.name}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

export default function UsuariosPage() {
  const { companyId, can } = useActiveCompany()
  const { user } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const members = useMembers(companyId)
  const roles = useRoles(companyId)
  const branches = useBranches(companyId)
  const admin = can('usuarios.administrar')
  const activeBranches = useMemo(() => (branches.data ?? []).filter((b) => b.status === 'activo'), [branches.data])
  const [creating, setCreating] = useState<NewUser | null>(null)
  const [editing, setEditing] = useState<EditUser | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const branchNames = (ids: string[]) => ids.map((id) => branches.data?.find((b) => b.id === id)?.name).filter(Boolean).join(', ')
  const reload = () => qc.invalidateQueries({ queryKey: ['members', companyId] })

  const create = useMutation({
    mutationFn: async (f: NewUser) => {
      if (!f.role_id) throw new Error('Seleccione un rol')
      if (f.mode === 'username' && !USERNAME_RE.test(f.email.trim().toLowerCase())) {
        throw new Error('El nombre de usuario debe tener de 3 a 30 letras minúsculas o números (sin espacios ni tildes); puede usar punto o guion. Ej.: maria')
      }
      const { data, error } = await supabase.functions.invoke('admin-users', {
        body: {
          company_id: companyId, email: f.mode === 'username' ? loginToEmail(f.email) : f.email, full_name: f.full_name, password: f.mode === 'invite' ? undefined : f.password,
          role_id: f.role_id, all_branches: f.all_branches, branch_ids: f.branch_ids,
          redirect_to: `${window.location.origin}${window.location.pathname}#/restablecer`,
        },
      })
      if (error) {
        const ctx = (error as { context?: Response }).context
        const body = ctx ? await ctx.json().catch(() => null) : null
        throw new Error(body?.message ?? error.message)
      }
      assertRpcOk(data)
    },
    onSuccess: async () => { toast.success('Usuario agregado'); setCreating(null); await reload() },
    onError: (e) => setErr(friendlyError(e)),
  })

  const update = useMutation({
    mutationFn: async (f: EditUser) => {
      const { data, error } = await supabase.rpc('update_member', {
        p_member_id: f.member.member_id, p_role_id: f.role_id, p_status: f.status,
        p_all_branches: f.all_branches, p_branch_ids: f.all_branches ? null : f.branch_ids,
      })
      if (error) throw error
      assertRpcOk(data)
    },
    onSuccess: async () => { toast.success('Acceso actualizado'); setEditing(null); await reload() },
    onError: (e) => setErr(friendlyError(e)),
  })

  // Cambio de contraseña por el administrador (para quien la olvidó; los usuarios sin correo no pueden recuperarla solos).
  const [pwFor, setPwFor] = useState<Member | null>(null)
  const [pw, setPw] = useState({ a: '', b: '' })
  const setPassword = useMutation({
    mutationFn: async () => {
      if (!pwFor) return
      if (pw.a !== pw.b) throw new Error('Las dos contraseñas no coinciden')
      const { data, error } = await supabase.functions.invoke('admin-users', {
        body: { action: 'set_password', company_id: companyId, member_id: pwFor.member_id, password: pw.a },
      })
      if (error) {
        const ctx = (error as { context?: Response }).context
        const body = ctx ? await ctx.json().catch(() => null) : null
        throw new Error(body?.message ?? error.message)
      }
      assertRpcOk(data)
    },
    onSuccess: () => { toast.success(`Contraseña cambiada. Entréguesela a ${pwFor?.full_name || 'la persona'}.`); setPwFor(null) },
    onError: (e) => setErr(friendlyError(e)),
  })

  // Acceso directo desde el panel: /usuarios?nuevo=1 abre el alta.
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    if (params.get('nuevo') !== '1' || !admin || !roles.data) return
    setParams({}, { replace: true })
    setErr(null)
    setCreating({ email: '', full_name: '', password: '', mode: 'username', role_id: roles.data.find((r) => r.code === 'cajero')?.id ?? '', all_branches: false, branch_ids: [] })
  }, [params, admin, roles.data, setParams])

  if (members.isLoading || roles.isLoading) return <Spinner />
  return (
    <>
      <PageHeader title="Usuarios" subtitle="Personas con acceso al sistema, su rol y sus sucursales"
        actions={admin && <Button icon={<UserPlus className="size-4" />} onClick={() => {
          setErr(null)
          setCreating({ email: '', full_name: '', password: '', mode: 'username', role_id: roles.data?.find((r) => r.code === 'cajero')?.id ?? '', all_branches: false, branch_ids: [] })
        }}>Agregar usuario</Button>} />
      <Card>
        <ErrorBox error={members.error ? friendlyError(members.error) : null} />
        <DataTable rows={members.data ?? []} rowKey={(r) => r.member_id}
          columns={[
            { key: 'name', header: 'Nombre', cell: (r) => <div><div className="font-medium">{r.full_name || '—'}</div><div className="text-xs text-slate-500">{isUsernameAccount(r.email) ? <>Usuario: <b>{displayLogin(r.email)}</b> · sin correo</> : r.email}</div></div> },
            { key: 'role', header: 'Rol', cell: (r) => <Badge tone={r.role_code === 'superadmin' ? 'amber' : 'blue'}>{r.role_name}</Badge> },
            { key: 'branches', header: 'Sucursales', cell: (r) => (r.all_branches ? 'Todas' : branchNames(r.branch_ids) || '—') },
            { key: 'status', header: 'Estado', cell: (r) => <StatusBadge status={r.status} /> },
          ]}
          actions={admin ? (r) => r.user_id === user?.id ? <span className="text-xs text-slate-400">Usted</span> : (
            <div className="flex justify-end gap-1">
              <Button variant="ghost" onClick={() => { setErr(null); setEditing({ member: r, role_id: r.role_id, status: r.status, all_branches: r.all_branches, branch_ids: r.branch_ids }) }}>Editar acceso</Button>
              <Button variant="ghost" icon={<KeyRound className="size-4" />} onClick={() => { setErr(null); setPw({ a: '', b: '' }); setPwFor(r) }}>Cambiar contraseña</Button>
            </div>
          ) : undefined}
        />
      </Card>

      <Modal open={!!creating} onClose={() => setCreating(null)} title="Agregar usuario" size="lg"
        footer={<><Button variant="secondary" onClick={() => setCreating(null)}>Cancelar</Button><Button form="new-user" type="submit" loading={create.isPending}>Agregar</Button></>}>
        {creating && (
          <form id="new-user" className="grid gap-3 sm:grid-cols-2" onSubmit={(e: FormEvent) => { e.preventDefault(); setErr(null); create.mutate(creating) }}>
            <Field label="Nombre completo">{(id) => <Input id={id} required value={creating.full_name} onChange={(e) => setCreating({ ...creating, full_name: e.target.value })} />}</Field>
            <Field label="Forma de acceso">{(id) => (
              <Select id={id} value={creating.mode} onChange={(e) => setCreating({ ...creating, mode: e.target.value as NewUser['mode'] })}>
                <option value="username">Nombre de usuario (sin correo)</option>
                <option value="password">Correo y contraseña inicial</option>
                <option value="invite">Correo con invitación</option>
              </Select>
            )}</Field>
            {creating.mode === 'username' ? (
              <Field label="Nombre de usuario" hint="Con esto entra al sistema. Minúsculas y números, sin espacios. Ej.: maria">{(id) => <Input id={id} required autoCapitalize="none" spellCheck={false} value={creating.email} onChange={(e) => setCreating({ ...creating, email: e.target.value.toLowerCase().replace(/\s/g, '') })} />}</Field>
            ) : (
              <Field label="Correo electrónico">{(id) => <Input id={id} type="email" required value={creating.email} onChange={(e) => setCreating({ ...creating, email: e.target.value })} />}</Field>
            )}
            {creating.mode !== 'invite' ? (
              <Field label="Contraseña inicial" hint="Mín. 10 caracteres con letras y números">{(id) => <Input id={id} type="password" autoComplete="new-password" required value={creating.password} onChange={(e) => setCreating({ ...creating, password: e.target.value })} />}</Field>
            ) : <p className="self-end text-xs text-slate-500">Requiere el servidor de correo configurado en Supabase.</p>}
            <Field label="Rol" className="sm:col-span-2">{(id) => (
              <Select id={id} required value={creating.role_id} onChange={(e) => setCreating({ ...creating, role_id: e.target.value })}>
                <option value="">Seleccione…</option>
                {roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            )}</Field>
            <div className="sm:col-span-2"><BranchPicker value={creating} branches={activeBranches} onChange={(a) => setCreating({ ...creating, ...a })} /></div>
            <div className="sm:col-span-2"><ErrorBox error={err} /></div>
          </form>
        )}
      </Modal>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Acceso de ${editing?.member.full_name || editing?.member.email || ''}`} size="lg"
        footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancelar</Button><Button form="edit-user" type="submit" loading={update.isPending}>Guardar</Button></>}>
        {editing && (
          <form id="edit-user" className="grid gap-3 sm:grid-cols-2" onSubmit={(e: FormEvent) => { e.preventDefault(); setErr(null); update.mutate(editing) }}>
            <Field label="Rol">{(id) => (
              <Select id={id} value={editing.role_id} onChange={(e) => setEditing({ ...editing, role_id: e.target.value })}>
                {roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            )}</Field>
            <Field label="Estado">{(id) => (
              <Select id={id} value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })}>
                <option value="activo">Activo</option><option value="inactivo">Inactivo (sin acceso)</option>
              </Select>
            )}</Field>
            <div className="sm:col-span-2"><BranchPicker value={editing} branches={activeBranches} onChange={(a) => setEditing({ ...editing, ...a })} /></div>
            <div className="sm:col-span-2"><ErrorBox error={err} /></div>
          </form>
        )}
      </Modal>

      <Modal open={!!pwFor} onClose={() => setPwFor(null)} title={`Cambiar contraseña de ${pwFor?.full_name || displayLogin(pwFor?.email)}`}
        footer={<><Button variant="secondary" onClick={() => setPwFor(null)}>Cancelar</Button><Button form="set-pw" type="submit" loading={setPassword.isPending}>Cambiar contraseña</Button></>}>
        {pwFor && (
          <form id="set-pw" className="grid gap-3" onSubmit={(e: FormEvent) => { e.preventDefault(); setErr(null); setPassword.mutate() }}>
            <p className="text-sm text-slate-600">
              {isUsernameAccount(pwFor.email) ? <>Usuario: <b>{displayLogin(pwFor.email)}</b>. </> : null}
              Escriba la nueva contraseña y entréguesela a la persona. Queda registrado en la bitácora quién la cambió.
            </p>
            <Field label="Nueva contraseña" hint="Mín. 10 caracteres con letras y números">{(id) => <Input id={id} type="password" autoComplete="new-password" required value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} />}</Field>
            <Field label="Repita la contraseña">{(id) => <Input id={id} type="password" autoComplete="new-password" required value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} />}</Field>
            <ErrorBox error={err} />
          </form>
        )}
      </Modal>
    </>
  )
}

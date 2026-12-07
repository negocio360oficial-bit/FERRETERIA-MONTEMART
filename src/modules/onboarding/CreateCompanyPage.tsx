import { useState, type FormEvent } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { useCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { Button, ErrorBox, Field, Input, Select } from '@/components/ui'
import { friendlyError } from '@/lib/errors'
import { AuthLayout } from '../auth/AuthLayout'

export default function CreateCompanyPage() {
  const { signOut, user } = useAuth()
  const { refresh } = useCompany()
  const [f, setF] = useState({ name: '', legal: '', tax: '', currency: 'NIO', branch: 'Sucursal Matriz' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('create_company', {
      p_name: f.name, p_legal_name: f.legal || null, p_tax_id: f.tax || null, p_currency: f.currency, p_branch_name: f.branch,
    })
    setBusy(false)
    if (error) return setError(friendlyError(error))
    await refresh()
  }

  return (
    <AuthLayout title="Registre su empresa para comenzar">
      <p className="mb-4 text-xs text-slate-500">
        Sesión: {user?.email}. Si su empresa ya existe, pida a su administrador que le dé acceso en lugar de crear una nueva.
      </p>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label="Nombre comercial">{(id) => <Input id={id} required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
        <Field label="Razón social">{(id) => <Input id={id} value={f.legal} onChange={(e) => setF({ ...f, legal: e.target.value })} />}</Field>
        <Field label="RUC / Identificación fiscal">{(id) => <Input id={id} value={f.tax} onChange={(e) => setF({ ...f, tax: e.target.value })} />}</Field>
        <Field label="Moneda">{(id) => (
          <Select id={id} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>
            <option value="NIO">NIO · Córdoba nicaragüense</option>
            <option value="USD">USD · Dólar estadounidense</option>
          </Select>
        )}</Field>
        <Field label="Nombre de la sucursal principal">{(id) => <Input id={id} required value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })} />}</Field>
        <ErrorBox error={error} />
        <Button type="submit" loading={busy}>Crear empresa</Button>
        <Button type="button" variant="ghost" onClick={() => signOut()}>Cerrar sesión</Button>
      </form>
    </AuthLayout>
  )
}

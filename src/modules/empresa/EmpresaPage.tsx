import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { Button, Card, ErrorBox, Field, Input, PageHeader, Spinner, Textarea, useToast } from '@/components/ui'

type Company = { id: string; name: string; legal_name: string | null; tax_id: string | null; address: string | null; phone: string | null; email: string | null; currency_code: string }

export default function EmpresaPage() {
  const { companyId, can, refresh } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const editable = can('empresa.editar')

  const q = useQuery({
    queryKey: ['company', companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from('companies')
        .select('id,name,legal_name,tax_id,address,phone,email,currency_code').eq('id', companyId).single()
      if (error) throw error
      return data as Company
    },
  })
  const [f, setF] = useState<Company | null>(null)
  useEffect(() => { if (q.data) setF(q.data) }, [q.data])

  const save = useMutation({
    mutationFn: async (c: Company) => {
      if (c.name.trim().length < 2) throw new Error('El nombre es obligatorio')
      if (c.email && !/^\S+@\S+\.\S+$/.test(c.email)) throw new Error('Correo no válido')
      const { error } = await supabase.from('companies').update({
        name: c.name.trim(), legal_name: c.legal_name || null, tax_id: c.tax_id || null,
        address: c.address || null, phone: c.phone || null, email: c.email || null,
      }).eq('id', companyId).select('id').single()
      if (error) throw error
    },
    onSuccess: async () => {
      toast.success('Datos de la empresa guardados')
      await qc.invalidateQueries({ queryKey: ['company', companyId] })
      await refresh()
    },
    onError: (e) => toast.error(friendlyError(e)),
  })

  if (q.isLoading || !f) return <Spinner />
  if (q.error) return <ErrorBox error={friendlyError(q.error)} />
  const set = (k: keyof Company) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  return (
    <>
      <PageHeader title="Empresa" subtitle="Datos generales usados en documentos e impresiones" />
      <Card>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(f) }}>
          <fieldset disabled={!editable} className="contents">
            <Field label="Nombre comercial">{(id) => <Input id={id} required value={f.name} onChange={set('name')} />}</Field>
            <Field label="Razón social">{(id) => <Input id={id} value={f.legal_name ?? ''} onChange={set('legal_name')} />}</Field>
            <Field label="RUC / Identificación fiscal">{(id) => <Input id={id} value={f.tax_id ?? ''} onChange={set('tax_id')} />}</Field>
            <Field label="Teléfono">{(id) => <Input id={id} type="tel" value={f.phone ?? ''} onChange={set('phone')} />}</Field>
            <Field label="Correo">{(id) => <Input id={id} type="email" value={f.email ?? ''} onChange={set('email')} />}</Field>
            <Field label="Moneda base" hint="Se define al crear la empresa">{(id) => <Input id={id} value={f.currency_code} disabled />}</Field>
            <Field label="Dirección" className="sm:col-span-2">{(id) => <Textarea id={id} value={f.address ?? ''} onChange={set('address')} />}</Field>
          </fieldset>
          {editable && <div className="sm:col-span-2 flex justify-end"><Button type="submit" loading={save.isPending}>Guardar cambios</Button></div>}
        </form>
      </Card>
    </>
  )
}

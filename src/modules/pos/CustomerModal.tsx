import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { UserPlus } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { Button, ErrorBox, Field, Input, Modal, Spinner } from '@/components/ui'
import { searchCustomers, type Customer } from './api'

export function CustomerModal({ companyId, onClose, onPick }: { companyId: string; onClose: () => void; onPick: (c: Customer) => void }) {
  const { can } = useActiveCompany()
  const [t, setT] = useState('')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [f, setF] = useState({ name: '', tax_id: '', phone: '' })
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { const x = setTimeout(() => setQ(t), 250); return () => clearTimeout(x) }, [t])
  const r = useQuery({ queryKey: ['customers_search', companyId, q], queryFn: () => searchCustomers(companyId, q) })
  async function add() {
    if (f.name.trim().length < 2) return setErr('Indique el nombre')
    const { data, error } = await supabase.from('customers').insert({ company_id: companyId, name: f.name.trim(), tax_id: f.tax_id.trim() || null, phone: f.phone.trim() || null }).select('*').single()
    if (error) return setErr(friendlyError(error))
    onPick(data as Customer)
  }
  return (
    <Modal open title="Buscar cliente" onClose={onClose} size="lg">
      <ErrorBox error={err} />
      {adding ? (
        <div className="flex flex-col gap-3">
          <Field label="Nombre *">{(id) => <Input id={id} autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
          <Field label="RUC / cédula">{(id) => <Input id={id} value={f.tax_id} onChange={(e) => setF({ ...f, tax_id: e.target.value })} />}</Field>
          <Field label="Teléfono">{(id) => <Input id={id} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />}</Field>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setAdding(false)}>Volver</Button><Button onClick={() => void add()}>Guardar y usar</Button></div>
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            <Input autoFocus placeholder="Nombre, código, RUC o teléfono…" value={t} onChange={(e) => setT(e.target.value)} />
            {can('clientes.administrar') && <Button variant="secondary" icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>Nuevo</Button>}
          </div>
          {r.isLoading ? <Spinner /> : r.error ? <ErrorBox error={friendlyError(r.error)} /> : (
            <ul className="mt-3 divide-y divide-slate-100">
              {r.data?.map((c) => (
                <li key={c.id}><button className="w-full px-2 py-2 text-left hover:bg-sky-50" onClick={() => onPick(c)}>
                  <span className="block font-medium">{c.name}</span>
                  <span className="text-xs text-slate-500">{[c.code, c.tax_id, c.phone].filter(Boolean).join(' · ')}</span>
                </button></li>
              ))}
            </ul>
          )}
        </>
      )}
    </Modal>
  )
}

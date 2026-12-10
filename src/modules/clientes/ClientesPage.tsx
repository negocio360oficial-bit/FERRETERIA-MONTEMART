import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileText, Plus } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatMoney } from '@/lib/money'
import { Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge, Textarea, useToast } from '@/components/ui'
import { usePriceLists } from '@/modules/inventario/api'
import { searchCustomers, usePosSettings, type Customer } from '@/modules/pos/api'

const blank = { name: '', code: '', legal_name: '', tax_id: '', phone: '', email: '', address: '', price_list_position: '1', credit_limit: '0', credit_days: '0', notes: '', status: 'activo' }

export default function ClientesPage() {
  const { companyId, money, can } = useActiveCompany()
  const settings = usePosSettings(companyId)
  // Cliente nuevo: se proponen los días y el límite de crédito de la configuración (solo si el usuario puede asignar crédito).
  const newCustomer = () => can('clientes.limite_credito') && settings.data
    ? { ...blank, credit_limit: String(settings.data.credit_default_limit), credit_days: String(settings.data.credit_default_days) }
    : { ...blank }
  const lists = usePriceLists(companyId)
  const toast = useToast()
  const [t, setT] = useState('')
  const [edit, setEdit] = useState<(typeof blank & { id?: string; is_default?: boolean }) | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const list = useQuery({ queryKey: ['customers', companyId, t], queryFn: () => searchCustomers(companyId, t) })
  const admin = can('clientes.administrar')
  const nav = useNavigate()

  async function save() {
    if (!edit) return
    if (edit.name.trim().length < 2) return setErr('Indique el nombre')
    setBusy(true); setErr(null)
    const row: Record<string, unknown> = {
      name: edit.name.trim(), code: edit.code.trim() || null, legal_name: edit.legal_name.trim() || null, tax_id: edit.tax_id.trim() || null,
      phone: edit.phone.trim() || null, email: edit.email.trim() || null, address: edit.address.trim() || null,
      price_list_position: Number(edit.price_list_position), notes: edit.notes.trim() || null, status: edit.status,
    }
    if (can('clientes.limite_credito')) { row.credit_limit = Number(edit.credit_limit) || 0; row.credit_days = Number(edit.credit_days) || 0 }
    const r = edit.id ? await supabase.from('customers').update(row).eq('id', edit.id) : await supabase.from('customers').insert({ ...row, company_id: companyId })
    setBusy(false)
    if (r.error) return setErr(friendlyError(r.error))
    toast.success('Cliente guardado'); setEdit(null); void list.refetch()
  }
  const open = (c: Customer) => setEdit({
    id: c.id, is_default: c.is_default, name: c.name, code: c.code ?? '', legal_name: c.legal_name ?? '', tax_id: c.tax_id ?? '', phone: c.phone ?? '', email: c.email ?? '',
    address: c.address ?? '', price_list_position: String(c.price_list_position), credit_limit: String(c.credit_limit), credit_days: String(c.credit_days), notes: c.notes ?? '', status: c.status,
  })
  const set = (p: Partial<typeof blank>) => setEdit({ ...edit!, ...p })
  return (
    <>
      <PageHeader title="Clientes" actions={admin && <Button icon={<Plus className="size-4" />} onClick={() => { setErr(null); setEdit(newCustomer()) }}>Nuevo cliente</Button>} />
      <Card>
        <Input className="mb-3" placeholder="Buscar por nombre, código, RUC o teléfono…" value={t} onChange={(e) => setT(e.target.value)} />
        {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={friendlyError(list.error)} /> : (
          <DataTable rows={list.data ?? []} rowKey={(c) => c.id} onRowClick={admin ? open : undefined}
            actions={can('cxc.ver') ? (c) => !c.is_default && <Button variant="ghost" className="min-h-8! py-1!" icon={<FileText className="size-4" />} onClick={() => nav(`/cxc/${c.id}`)}>Estado de cuenta</Button> : undefined}
            columns={[
            { key: 'c', header: 'Código', cell: (c) => c.code },
            { key: 'n', header: 'Nombre', cell: (c) => <b>{c.name}</b> },
            { key: 'r', header: 'RUC / cédula', cell: (c) => c.tax_id },
            { key: 'p', header: 'Teléfono', cell: (c) => c.phone },
            { key: 'l', header: 'Lista', cell: (c) => lists.data?.find((l) => l.position === c.price_list_position)?.name },
            { key: 'k', header: 'Crédito', cell: (c) => Number(c.credit_limit) > 0 ? formatMoney(c.credit_limit, money) : '' },
            { key: 's', header: 'Estado', cell: (c) => <StatusBadge status={c.status} /> },
          ]} />
        )}
      </Card>
      {edit && (
        <Modal open size="lg" title={edit.id ? 'Editar cliente' : 'Nuevo cliente'} onClose={() => setEdit(null)}
          footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancelar</Button><Button loading={busy} onClick={() => void save()}>Guardar</Button></>}>
          <ErrorBox error={err} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nombre *" className="sm:col-span-2">{(i) => <Input id={i} value={edit.name} onChange={(e) => set({ name: e.target.value })} />}</Field>
            <Field label="Código">{(i) => <Input id={i} value={edit.code} onChange={(e) => set({ code: e.target.value })} />}</Field>
            <Field label="RUC / cédula">{(i) => <Input id={i} value={edit.tax_id} onChange={(e) => set({ tax_id: e.target.value })} />}</Field>
            <Field label="Razón social">{(i) => <Input id={i} value={edit.legal_name} onChange={(e) => set({ legal_name: e.target.value })} />}</Field>
            <Field label="Teléfono">{(i) => <Input id={i} value={edit.phone} onChange={(e) => set({ phone: e.target.value })} />}</Field>
            <Field label="Correo">{(i) => <Input id={i} type="email" value={edit.email} onChange={(e) => set({ email: e.target.value })} />}</Field>
            <Field label="Lista de precios">{(i) => (
              <Select id={i} value={edit.price_list_position} onChange={(e) => set({ price_list_position: e.target.value })}>
                {lists.data?.filter((l) => l.status === 'activo').map((l) => <option key={l.id} value={l.position}>{l.name}</option>)}
              </Select>
            )}</Field>
            <Field label="Dirección" className="sm:col-span-2">{(i) => <Input id={i} value={edit.address} onChange={(e) => set({ address: e.target.value })} />}</Field>
            {can('clientes.limite_credito') && <>
              <Field label="Límite de crédito">{(i) => <Input id={i} inputMode="decimal" value={edit.credit_limit} onChange={(e) => set({ credit_limit: e.target.value })} />}</Field>
              <Field label="Días de crédito">{(i) => <Input id={i} inputMode="numeric" value={edit.credit_days} onChange={(e) => set({ credit_days: e.target.value })} />}</Field>
            </>}
            {!edit.is_default && edit.id && <Field label="Estado">{(i) => <Select id={i} value={edit.status} onChange={(e) => set({ status: e.target.value })}><option value="activo">Activo</option><option value="inactivo">Inactivo</option></Select>}</Field>}
            <Field label="Notas" className="sm:col-span-2">{(i) => <Textarea id={i} rows={2} value={edit.notes} onChange={(e) => set({ notes: e.target.value })} />}</Field>
          </div>
        </Modal>
      )}
    </>
  )
}

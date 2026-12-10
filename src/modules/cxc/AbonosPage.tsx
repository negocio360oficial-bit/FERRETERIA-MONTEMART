import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Ban, Plus, Printer } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { addMoney, formatDateTime, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, PageHeader, Select, Spinner, useToast } from '@/components/ui'
import { CustomerModal } from '@/modules/pos/CustomerModal'
import { printCustomerPayment } from '@/modules/pos/ticket'
import { AbonoModal } from './AbonoModal'
import { VoidPaymentModal } from './VoidPaymentModal'
import type { CustomerPayment } from './api'

const today = () => new Date().toLocaleDateString('en-CA')

/** Catálogo de abonos de clientes: consulta por fechas, reimpresión y anulación. */
export default function AbonosPage() {
  const { companyId, branch, money, timezone, can } = useActiveCompany()
  const nav = useNavigate()
  const toast = useToast()
  const [from, setFrom] = useState(() => { const d = new Date(); d.setDate(1); return d.toLocaleDateString('en-CA') })
  const [to, setTo] = useState(today)
  const [status, setStatus] = useState('aplicado')
  const [pick, setPick] = useState(false)
  const [abono, setAbono] = useState<{ id: string; name: string } | null>(null)
  const [voiding, setVoiding] = useState<CustomerPayment | null>(null)
  const list = useQuery({
    queryKey: ['customer_payments', 'list', companyId, branch?.id, from, to, status],
    queryFn: async () => {
      // Rango en hora local de Nicaragua (UTC−6).
      let q = supabase.from('customer_payments').select('*, customers(name), payment_methods(name)')
        .eq('company_id', companyId).gte('created_at', `${from}T00:00:00-06:00`).lte('created_at', `${to}T23:59:59.999-06:00`)
        .order('created_at', { ascending: false }).limit(500)
      if (branch) q = q.eq('branch_id', branch.id)
      if (status) q = q.eq('status', status)
      const { data, error } = await q
      if (error) throw error
      return data as CustomerPayment[]
    },
  })
  const rows = list.data ?? []
  const total = addMoney(rows.filter((p) => p.status === 'aplicado').map((p) => Number(p.amount)))

  return (
    <>
      <PageHeader title="Catálogo de abonos" subtitle={branch?.name}
        actions={can('cxc.abonar') && <Button icon={<Plus className="size-4" />} onClick={() => setPick(true)}>Nuevo abono</Button>} />
      <Card>
        <div className="mb-3 grid gap-3 sm:grid-cols-4">
          <Field label="Desde">{(i) => <Input id={i} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="Hasta">{(i) => <Input id={i} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
          <Field label="Estado">{(i) => (
            <Select id={i} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="aplicado">Aplicados</option><option value="anulado">Anulados</option><option value="">Todos</option>
            </Select>
          )}</Field>
          <div className="flex items-end"><p className="rounded bg-emerald-50 px-3 py-2 text-sm">Total cobrado: <b className="text-emerald-800">{formatMoney(total, money)}</b></p></div>
        </div>
        {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={friendlyError(list.error)} /> : (
          <DataTable rows={rows} rowKey={(p) => p.id} empty="Sin abonos en el periodo" onRowClick={(p) => nav(`/cxc/${p.customer_id}`)}
            actions={(p) => <>
              <Button variant="ghost" className="min-h-8! py-1!" icon={<Printer className="size-4" />} onClick={() => void printCustomerPayment(p.id, money, { copy: true }).catch((e) => toast.error(friendlyError(e)))}>Recibo</Button>
              {p.status === 'aplicado' && can('cxc.anular') && <Button variant="ghost" className="min-h-8! py-1! text-red-700" icon={<Ban className="size-4" />} onClick={() => setVoiding(p)}>Anular</Button>}
            </>}
            columns={[
              { key: 'n', header: 'Recibo', cell: (p) => <span className="font-mono">{p.number}</span> },
              { key: 'f', header: 'Fecha', cell: (p) => formatDateTime(p.created_at, timezone) },
              { key: 'c', header: 'Cliente', cell: (p) => <b>{p.customers?.name}</b> },
              { key: 'm', header: 'Forma de pago', cell: (p) => <>{p.payment_methods?.name}{p.reference && <span className="text-xs text-slate-500"> ({p.reference})</span>}</> },
              { key: 'i', header: 'Monto', cell: (p) => formatMoney(p.amount, money) },
              { key: 'e', header: 'Estado', cell: (p) => <Badge tone={p.status === 'aplicado' ? 'green' : 'red'}>{p.status}</Badge> },
            ]} />
        )}
      </Card>
      {pick && (
        <CustomerModal companyId={companyId} onClose={() => setPick(false)}
          onPick={(c) => { setPick(false); if (c.is_default) toast.error('Seleccione un cliente con crédito'); else setAbono(c) }} />
      )}
      {abono && <AbonoModal customer={abono} onClose={() => setAbono(null)} onDone={() => void list.refetch()} />}
      {voiding && <VoidPaymentModal payment={voiding} onClose={() => setVoiding(null)} onDone={() => void list.refetch()} />}
    </>
  )
}

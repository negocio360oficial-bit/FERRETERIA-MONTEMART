import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { Ban, HandCoins, Printer } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatDate, formatDateTime, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, PageHeader, Spinner, Toggle, useToast } from '@/components/ui'
import { useCustomerCredit, type Customer } from '@/modules/pos/api'
import { printCustomerPayment, printSale } from '@/modules/pos/ticket'
import { AbonoModal } from './AbonoModal'
import { VoidPaymentModal } from './VoidPaymentModal'
import { daysLate, useReceivables, type CustomerPayment } from './api'

/** Estado de cuenta de un cliente: cuentas por cobrar, abonos y saldo. */
export default function EstadoCuentaPage() {
  const { id = '' } = useParams()
  const { money, timezone, can } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const [all, setAll] = useState(false)
  const [abono, setAbono] = useState(false)
  const [voiding, setVoiding] = useState<CustomerPayment | null>(null)
  const cust = useQuery({
    queryKey: ['customer', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('customers').select('*').eq('id', id).single()
      if (error) throw error
      return data as Customer
    },
  })
  const credit = useCustomerCredit(id)
  const recs = useReceivables(id, all)
  const pays = useQuery({
    queryKey: ['customer_payments', 'customer', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('customer_payments')
        .select('*, payment_methods(name), payment_allocations(amount, receivable_id, accounts_receivable(number))')
        .eq('customer_id', id).order('created_at', { ascending: false }).limit(200)
      if (error) throw error
      return data as CustomerPayment[]
    },
  })
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['receivables', id] })
    void qc.invalidateQueries({ queryKey: ['customer_credit', id] })
    void qc.invalidateQueries({ queryKey: ['customer_payments'] })
    void qc.invalidateQueries({ queryKey: ['cartera'] })
  }
  const reprint = (p: CustomerPayment) => printCustomerPayment(p.id, money, { copy: true }).catch((e) => toast.error(friendlyError(e)))

  if (cust.isLoading) return <Spinner />
  if (cust.error || !cust.data) return <ErrorBox error={friendlyError(cust.error)} />
  const c = cust.data
  const cr = credit.data
  return (
    <>
      <PageHeader title={`Estado de cuenta · ${c.name}`} subtitle={[c.code, c.tax_id, c.phone].filter(Boolean).join(' · ')}
        actions={can('cxc.abonar') && Number(cr?.balance ?? 0) > 0 && <Button variant="success" icon={<HandCoins className="size-4" />} onClick={() => setAbono(true)}>Registrar abono</Button>} />
      {credit.error ? <ErrorBox error={friendlyError(credit.error)} /> : cr && (
        <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-5">
          <Box label="Límite de crédito" value={formatMoney(cr.credit_limit, money)} sub={`${cr.credit_days} días de plazo`} />
          <Box label="Saldo" value={formatMoney(cr.balance, money)} sub={`${cr.open_count} cuenta(s) pendiente(s)`} />
          <Box label="Disponible" value={formatMoney(cr.available, money)} tone="text-emerald-700" />
          <Box label="Vencido" value={formatMoney(cr.overdue, money)} tone={Number(cr.overdue) > 0 ? 'text-red-700' : 'text-slate-800'} />
          <Box label="Vence primero" value={cr.oldest_due ? formatDate(cr.oldest_due) : '—'} />
        </div>
      )}

      <Card title="Cuentas por cobrar" actions={<Toggle checked={all} onChange={setAll} label="Incluir pagadas y anuladas" />}>
        {recs.isLoading ? <Spinner /> : recs.error ? <ErrorBox error={friendlyError(recs.error)} /> : (
          <DataTable rows={recs.data ?? []} rowKey={(r) => r.id} empty="Sin cuentas pendientes"
            actions={(r) => <Button variant="ghost" className="min-h-8! py-1!" icon={<Printer className="size-4" />} onClick={() => printSale(r.sale_id, money, { copy: true }).catch((e) => toast.error(friendlyError(e)))}>Venta</Button>}
            columns={[
              { key: 'n', header: 'Venta', cell: (r) => <span className="font-mono">{r.number}</span> },
              { key: 'f', header: 'Fecha', cell: (r) => formatDateTime(r.created_at, timezone) },
              { key: 'v', header: 'Vence', cell: (r) => {
                const late = daysLate(r.due_date)
                return <>{formatDate(r.due_date)}{r.status === 'pendiente' && late > 0 && <Badge tone="red">{late} días vencida</Badge>}</>
              } },
              { key: 'i', header: 'Importe', cell: (r) => formatMoney(r.amount, money) },
              { key: 's', header: 'Saldo', cell: (r) => <b>{formatMoney(r.balance, money)}</b> },
              { key: 'e', header: 'Estado', cell: (r) => <Badge tone={r.status === 'pendiente' ? 'amber' : r.status === 'pagada' ? 'green' : 'red'}>{r.status}</Badge> },
            ]} />
        )}
      </Card>

      <Card title="Abonos" className="mt-3">
        {pays.isLoading ? <Spinner /> : pays.error ? <ErrorBox error={friendlyError(pays.error)} /> : (
          <DataTable rows={pays.data ?? []} rowKey={(p) => p.id} empty="Sin abonos registrados"
            actions={(p) => <>
              <Button variant="ghost" className="min-h-8! py-1!" icon={<Printer className="size-4" />} onClick={() => void reprint(p)}>Recibo</Button>
              {p.status === 'aplicado' && can('cxc.anular') && <Button variant="ghost" className="min-h-8! py-1! text-red-700" icon={<Ban className="size-4" />} onClick={() => setVoiding(p)}>Anular</Button>}
            </>}
            columns={[
              { key: 'n', header: 'Recibo', cell: (p) => <span className="font-mono">{p.number}</span> },
              { key: 'f', header: 'Fecha', cell: (p) => formatDateTime(p.created_at, timezone) },
              { key: 'm', header: 'Forma de pago', cell: (p) => <>{p.payment_methods?.name}{p.reference && <span className="text-xs text-slate-500"> ({p.reference})</span>}</> },
              { key: 'a', header: 'Aplicado a', cell: (p) => p.payment_allocations?.map((a) => a.accounts_receivable?.number).join(', ') },
              { key: 'i', header: 'Monto', cell: (p) => <b className={p.status === 'anulado' ? 'line-through text-slate-400' : ''}>{formatMoney(p.amount, money)}</b> },
              { key: 'e', header: 'Estado', cell: (p) => <Badge tone={p.status === 'aplicado' ? 'green' : 'red'}>{p.status}</Badge> },
            ]} />
        )}
      </Card>
      {abono && <AbonoModal customer={c} onClose={() => setAbono(false)} onDone={refresh} />}
      {voiding && <VoidPaymentModal payment={voiding} onClose={() => setVoiding(null)} onDone={refresh} />}
    </>
  )
}

function Box({ label, value, sub, tone = 'text-slate-800' }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <p className="text-xs uppercase text-slate-500">{label}</p>
      <p className={`text-lg font-bold ${tone}`}>{value}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </div>
  )
}

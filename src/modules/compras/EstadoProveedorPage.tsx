import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Ban, Banknote } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatDate, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Modal, PageHeader, Spinner, Textarea, Toggle, useToast } from '@/components/ui'
import { daysLate } from '@/modules/cxc/api'
import { rpc } from '@/modules/pos/api'
import { PagoProveedorModal } from './PagoProveedorModal'
import { useSupplierPayables, useSupplierPayments, type SupplierPayment } from './api'

/** Estado de cuenta de un proveedor: facturas pendientes y pagos (con anulación). */
export default function EstadoProveedorPage() {
  const { id = '' } = useParams()
  const { companyId, money, can } = useActiveCompany()
  const [all, setAll] = useState(false)
  const [pay, setPay] = useState(false)
  const [voiding, setVoiding] = useState<SupplierPayment | null>(null)
  const sup = useQuery({
    queryKey: ['supplier', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('suppliers').select('id, trade_name, phone, payment_terms_days').eq('id', id).single()
      if (error) throw error
      return data
    },
  })
  const payables = useSupplierPayables(id, all)
  const payments = useSupplierPayments(companyId, id)
  const balance = (payables.data ?? []).filter((p) => p.status === 'pendiente').reduce((s, p) => s + Number(p.balance), 0)

  if (sup.isLoading) return <Spinner />
  if (sup.error) return <ErrorBox error={friendlyError(sup.error)} />
  return (
    <>
      <PageHeader title={sup.data!.trade_name} subtitle={`Saldo por pagar: ${formatMoney(balance, money)} · crédito ${sup.data!.payment_terms_days} días`}
        actions={<div className="flex gap-2">
          <Link to="/cxp" className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100"><ArrowLeft className="size-4" /> Cuentas por pagar</Link>
          {can('cxp.abonar') && balance > 0 && <Button icon={<Banknote className="size-4" />} onClick={() => setPay(true)}>Registrar pago</Button>}
        </div>} />
      <Card title="Facturas" actions={<Toggle checked={all} onChange={setAll} label="Incluir pagadas" />} className="mb-4">
        {payables.isLoading ? <Spinner /> : payables.error ? <ErrorBox error={friendlyError(payables.error)} /> : (
          <DataTable rows={payables.data ?? []} rowKey={(r) => r.id} empty="Sin facturas pendientes"
            columns={[
              { key: 'n', header: 'Factura', cell: (r) => <b className="font-mono">{r.number}</b> },
              { key: 'c', header: 'Compra', cell: (r) => r.purchases?.number },
              { key: 'f', header: 'Fecha', cell: (r) => formatDate(r.purchases?.invoice_date) },
              { key: 'v', header: 'Vence', cell: (r) => <>{formatDate(r.due_date)}{r.status === 'pendiente' && daysLate(r.due_date) > 0 && <span className="ml-1"><Badge tone="red">{daysLate(r.due_date)} días</Badge></span>}</> },
              { key: 'm', header: 'Importe', cell: (r) => formatMoney(r.amount, money) },
              { key: 's', header: 'Saldo', cell: (r) => r.status === 'pagada' ? <Badge tone="green">Pagada</Badge> : <b>{formatMoney(r.balance, money)}</b> },
            ]} />
        )}
      </Card>
      <Card title="Pagos">
        {payments.isLoading ? <Spinner /> : payments.error ? <ErrorBox error={friendlyError(payments.error)} /> : (
          <DataTable rows={payments.data ?? []} rowKey={(r) => r.id} empty="Sin pagos registrados"
            actions={can('cxp.anular') ? (r) => r.status === 'aplicado' && (
              <Button variant="ghost" className="min-h-8! py-1!" aria-label="Anular pago" icon={<Ban className="size-4 text-red-600" />} onClick={() => setVoiding(r)} />
            ) : undefined}
            columns={[
              { key: 'n', header: 'Número', cell: (r) => <b className="font-mono">{r.number}</b> },
              { key: 'f', header: 'Fecha', cell: (r) => formatDate(r.created_at) },
              { key: 'm', header: 'Forma de pago', cell: (r) => <>{r.payment_methods?.name}{r.reference && <span className="text-xs text-slate-500"> · {r.reference}</span>}{r.session_id && <span className="ml-1"><Badge tone="amber">Caja</Badge></span>}</> },
              { key: 'a', header: 'Aplicado a', cell: (r) => (r.supplier_payment_allocations ?? []).map((a) => a.accounts_payable?.number).join(', ') },
              { key: 'x', header: 'Monto', cell: (r) => formatMoney(r.amount, money) },
              { key: 's', header: 'Estado', cell: (r) => r.status === 'anulado' ? <span title={r.void_reason ?? ''}><Badge tone="slate">Anulado</Badge></span> : <Badge tone="green">Aplicado</Badge> },
            ]} />
        )}
      </Card>
      {pay && <PagoProveedorModal supplier={{ id, name: sup.data!.trade_name }} onClose={() => setPay(false)} />}
      {voiding && <VoidPayment payment={voiding} onClose={() => setVoiding(null)} />}
    </>
  )
}

function VoidPayment({ payment, onClose }: { payment: SupplierPayment; onClose: () => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    if (reason.trim().length < 5) return setErr('Indique el motivo de la anulación')
    setBusy(true); setErr(null)
    try {
      await rpc('void_supplier_payment', { p_payment: payment.id, p_reason: reason.trim() })
      toast.success(`Pago ${payment.number} anulado`)
      for (const k of ['payables', 'supplier_payables', 'supplier_payments', 'purchases', 'open_sessions']) void qc.invalidateQueries({ queryKey: [k] })
      onClose()
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open title={`Anular pago ${payment.number}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Volver</Button><Button variant="danger" loading={busy} onClick={() => void save()}>Anular pago</Button></>}>
      <div className="flex flex-col gap-3">
        <p className="text-sm">El saldo vuelve a las facturas. Si el pago salió de caja, solo se anula con el turno todavía abierto.</p>
        <ErrorBox error={err} />
        <Field label="Motivo">{(i) => <Textarea id={i} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      </div>
    </Modal>
  )
}

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Ban, HandCoins, Printer, ShoppingCart } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { addMoney, formatDate, formatMoney, roundMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, useToast } from '@/components/ui'
import { rpc } from '@/modules/pos/api'
import { printLayaway, printSale } from '@/modules/pos/ticket'
import { daysLate } from '@/modules/cxc/api'
import { AbonoApartadoModal } from './AbonoApartadoModal'
import { paidOf, useLayaways, type Layaway } from './api'

const STATUS: Record<string, { label: string; tone: 'green' | 'blue' | 'slate' }> = {
  vigente: { label: 'Vigente', tone: 'blue' }, liquidado: { label: 'Liquidado', tone: 'green' }, cancelado: { label: 'Cancelado', tone: 'slate' },
}

/** Tickets de apartados: abonos, liquidación, cancelación y reimpresión. */
export default function ApartadosPage() {
  const { companyId, money, can } = useActiveCompany()
  const toast = useToast()
  const [status, setStatus] = useState('vigente')
  const [t, setT] = useState('')
  const [pay, setPay] = useState<Layaway | null>(null)
  const [cancel, setCancel] = useState<Layaway | null>(null)
  const q = useLayaways(companyId, status)

  const rows = useMemo(() => {
    const s = t.trim().toLowerCase()
    return (q.data ?? []).filter((r) => !s || r.number.toLowerCase().includes(s) || r.customer_name.toLowerCase().includes(s))
  }, [q.data, t])
  const vigentes = rows.filter((r) => r.status === 'vigente')
  const pending = addMoney(vigentes.map((r) => Number(r.total) - paidOf(r)))
  const print = (id: string, copy = true) => printLayaway(id, money, { copy }).catch((e) => toast.error(friendlyError(e)))

  return (
    <>
      <PageHeader title="Tickets de apartados" subtitle="Mercancía reservada con anticipo; se entrega al liquidar"
        actions={can('pos.vender') && <Link to="/pos" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-600 px-3 text-sm font-medium text-white hover:bg-emerald-700"><ShoppingCart className="size-4" /> Nuevo apartado (POS)</Link>} />
      {status === 'vigente' && (
        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Kpi label="Apartados vigentes" value={String(vigentes.length)} />
          <Kpi label="Saldo por cobrar" value={formatMoney(pending, money)} tone="text-amber-700" />
          <Kpi label="Vencidos" value={String(vigentes.filter((r) => daysLate(r.due_date) > 0).length)} tone="text-red-700" />
        </div>
      )}
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Input className="max-w-sm" placeholder="Buscar número o cliente…" value={t} onChange={(e) => setT(e.target.value)} />
          <Select aria-label="Estado" className="max-w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="vigente">Vigentes</option><option value="liquidado">Liquidados</option><option value="cancelado">Cancelados</option><option value="">Todos</option>
          </Select>
        </div>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
          <DataTable rows={rows} rowKey={(r) => r.id} empty="No hay apartados"
            actions={(r) => (
              <div className="flex gap-1">
                {r.status === 'vigente' && can('apartados.crear') && <Button variant="secondary" className="min-h-8! py-1!" icon={<HandCoins className="size-4" />} onClick={() => setPay(r)}>Abonar</Button>}
                <Button variant="ghost" className="min-h-8! py-1!" aria-label="Imprimir" icon={<Printer className="size-4" />} onClick={() => void print(r.id)} />
                {r.status === 'vigente' && can('apartados.cancelar') && <Button variant="ghost" className="min-h-8! py-1!" aria-label="Cancelar apartado" icon={<Ban className="size-4 text-red-600" />} onClick={() => setCancel(r)} />}
              </div>
            )}
            columns={[
              { key: 'n', header: 'Número', cell: (r) => <b className="font-mono">{r.number}</b> },
              { key: 'c', header: 'Cliente', cell: (r) => r.customer_name },
              { key: 'f', header: 'Fecha', cell: (r) => formatDate(r.created_at) },
              { key: 'v', header: 'Liquidar antes de', cell: (r) => <>{formatDate(r.due_date)}{r.status === 'vigente' && daysLate(r.due_date) > 0 && <span className="ml-1"><Badge tone="red">Vencido</Badge></span>}</> },
              { key: 't', header: 'Total', cell: (r) => formatMoney(r.total, money) },
              { key: 'p', header: 'Pagado', cell: (r) => formatMoney(paidOf(r), money) },
              { key: 's', header: 'Saldo', cell: (r) => r.status === 'vigente' ? <b>{formatMoney(Number(r.total) - paidOf(r), money)}</b> : <span className="text-slate-400">—</span> },
              { key: 'e', header: 'Estado', cell: (r) => <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge> },
            ]} />
        )}
      </Card>
      {pay && <AbonoApartadoModal companyId={companyId} layaway={pay} money={money} onClose={() => setPay(null)}
        onDone={(r) => {
          toast.success(r.sale_id ? `Apartado ${pay.number} liquidado: entregue la mercancía` : `Abono registrado. Saldo ${formatMoney(r.balance, money)}`)
          void print(pay.id, false)
          if (r.sale_id) printSale(r.sale_id, money).catch((e) => toast.error(friendlyError(e)))
          setPay(null); void q.refetch()
        }} />}
      {cancel && <CancelModal layaway={cancel} onClose={() => setCancel(null)} onDone={() => { setCancel(null); void q.refetch() }} />}
    </>
  )
}

function CancelModal({ layaway, onClose, onDone }: { layaway: Layaway; onClose: () => void; onDone: () => void }) {
  const { money } = useActiveCompany()
  const toast = useToast()
  const paid = paidOf(layaway)
  const [reason, setReason] = useState('')
  const [refund, setRefund] = useState(String(paid))
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    const r = roundMoney(Number(refund.replace(',', '.')) || 0)
    if (reason.trim().length < 5) return setErr('Indique el motivo de la cancelación')
    if (r < 0 || r > paid) return setErr(`El reembolso debe estar entre 0 y ${formatMoney(paid, money)}`)
    setBusy(true); setErr(null)
    try {
      await rpc('cancel_layaway', { p_layaway: layaway.id, p_reason: reason.trim(), p_refund: r })
      toast.success(`Apartado ${layaway.number} cancelado; la mercancía regresó al inventario`)
      onDone()
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open title={`Cancelar apartado ${layaway.number}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Volver</Button><Button variant="danger" loading={busy} onClick={() => void save()}>Cancelar apartado</Button></>}>
      <div className="flex flex-col gap-3">
        <p className="text-sm">El cliente pagó <b>{formatMoney(paid, money)}</b>. La mercancía vuelve al inventario. El reembolso sale en efectivo de su turno de caja abierto; lo que no se reembolse queda retenido.</p>
        <ErrorBox error={err} />
        <Field label="Reembolso al cliente">{(i) => <Input id={i} inputMode="decimal" value={refund} onChange={(e) => setRefund(e.target.value)} />}</Field>
        <Field label="Motivo">{(i) => <Textarea id={i} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      </div>
    </Modal>
  )
}

function Kpi({ label, value, tone = 'text-slate-800' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <p className="text-xs uppercase text-slate-500">{label}</p>
      <p className={`text-lg font-bold ${tone}`}>{value}</p>
    </div>
  )
}

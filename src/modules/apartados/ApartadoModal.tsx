import { useState } from 'react'
import { newUuid } from '@/lib/uuid'
import { friendlyError } from '@/lib/errors'
import { addMoney, formatMoney, roundMoney, type MoneySettings } from '@/lib/money'
import { Button, ErrorBox, Field, Input, Modal, Spinner, Textarea } from '@/components/ui'
import { rpc, usePaymentMethods, type Customer } from '@/modules/pos/api'

type Result = { id: string; number: string; total: number; paid: number; balance: number; sale_id: string | null }

/**
 * Convierte el carrito en un apartado: reserva la mercancía y recibe el anticipo.
 * El servidor recalcula precios, valida cliente, turno y existencias.
 */
export function ApartadoModal({ companyId, total, money, customer, lines, listPosition, applyTax, onClose, onDone }: {
  companyId: string; total: number; money: MoneySettings; customer: Customer
  lines: unknown[]; listPosition: number; applyTax?: boolean
  onClose: () => void; onDone: (r: Result) => void
}) {
  const methods = usePaymentMethods(companyId)
  const [requestId] = useState(() => newUuid())
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [refs, setRefs] = useState<Record<string, string>>({})
  const [days, setDays] = useState('30')
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const list = (methods.data ?? []).filter((m) => m.status === 'activo' && m.kind !== 'credito')
  const num = (s: string | undefined) => { const n = Number((s ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? roundMoney(n) : 0 }
  const paid = addMoney(list.map((m) => num(amounts[m.id])))
  const balance = roundMoney(Math.max(0, total - paid))

  async function save() {
    const payments = list.filter((m) => num(amounts[m.id]) > 0).map((m) => ({ method_id: m.id, amount: num(amounts[m.id]), reference: refs[m.id]?.trim() || null }))
    if (!payments.length) return setErr('Indique el anticipo')
    if (paid > total) return setErr('El anticipo no puede superar el total')
    const missingRef = list.find((m) => num(amounts[m.id]) > 0 && m.requires_reference && !refs[m.id]?.trim())
    if (missingRef) return setErr(`Indique la referencia del pago con ${missingRef.name}`)
    const d = Number(days)
    if (!Number.isInteger(d) || d < 1 || d > 180) return setErr('El plazo debe ser de 1 a 180 días')
    setBusy(true); setErr(null)
    try {
      const r = await rpc<Result>('create_layaway', {
        p_company: companyId,
        p: { customer_id: customer.id, price_list_position: listPosition, due_days: d, notes: notes.trim() || null, lines, payments, client_request_id: requestId, apply_tax: applyTax ?? null },
      })
      onDone(r)
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open size="lg" title={`Apartado para ${customer.name}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button variant="success" loading={busy} onClick={() => void save()}>Crear apartado</Button></>}>
      {methods.isLoading ? <Spinner /> : (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded bg-slate-100 p-2"><p className="text-xs text-slate-500">Total</p><b className="text-lg">{formatMoney(total, money)}</b></div>
            <div className="rounded bg-emerald-50 p-2"><p className="text-xs text-slate-500">Anticipo</p><b className="text-lg text-emerald-700">{formatMoney(paid, money)}</b></div>
            <div className="rounded bg-amber-50 p-2"><p className="text-xs text-slate-500">Saldo</p><b className="text-lg text-amber-700">{formatMoney(balance, money)}</b></div>
          </div>
          <p className="text-sm text-slate-600">La mercancía queda reservada (sale del inventario) hasta que se liquide o se cancele el apartado.</p>
          <ErrorBox error={err} />
          {list.map((m) => (
            <div key={m.id} className="grid grid-cols-[1fr_8rem] items-center gap-2 sm:grid-cols-[1fr_8rem_10rem]">
              <span className="text-sm font-medium">{m.name}</span>
              <Input aria-label={`Anticipo con ${m.name}`} inputMode="decimal" placeholder="0.00" value={amounts[m.id] ?? ''} onChange={(e) => setAmounts({ ...amounts, [m.id]: e.target.value })} />
              {m.requires_reference && <Input aria-label={`Referencia de ${m.name}`} placeholder="Referencia" value={refs[m.id] ?? ''} onChange={(e) => setRefs({ ...refs, [m.id]: e.target.value })} />}
            </div>
          ))}
          <Field label="Plazo para liquidar (días)">{(i) => <Input id={i} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />}</Field>
          <Field label="Notas">{(i) => <Textarea id={i} rows={2} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
        </form>
      )}
    </Modal>
  )
}

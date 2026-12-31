import { useRef, useState } from 'react'
import { newUuid } from '@/lib/uuid'
import { useQueryClient } from '@tanstack/react-query'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatDate, formatMoney, roundMoney } from '@/lib/money'
import { Button, ErrorBox, Field, Input, Modal, Select, Spinner, Textarea, Toggle, useToast } from '@/components/ui'
import { rpc, useCustomerCredit, usePaymentMethods } from '@/modules/pos/api'
import { printCustomerPayment } from '@/modules/pos/ticket'
import { useReceivables } from './api'

/**
 * Registrar un abono. El servidor valida permiso, saldo, turno (efectivo) y
 * aplica el abono a las cuentas más antiguas si no se elige una cuenta.
 */
export function AbonoModal({ customer, onClose, onDone }: {
  customer: { id: string; name: string }
  onClose: () => void
  onDone?: () => void
}) {
  const { companyId, branch, money } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const methods = usePaymentMethods(companyId)
  const credit = useCustomerCredit(customer.id)
  const recs = useReceivables(customer.id, false)
  const [requestId] = useState(() => newUuid())
  const [methodId, setMethodId] = useState('')
  const [amount, setAmount] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [target, setTarget] = useState('')
  const [print, setPrint] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const enCurso = useRef(false)

  const list = (methods.data ?? []).filter((m) => m.status === 'activo' && m.kind !== 'credito')
  const method = list.find((m) => m.id === methodId) ?? list.find((m) => m.kind === 'efectivo') ?? list[0]
  const value = roundMoney(Number(amount.replace(',', '.')) || 0)
  const balance = Number(credit.data?.balance ?? 0)
  const targetRec = recs.data?.find((r) => r.id === target)

  async function save() {
    if (enCurso.current) return // Enter repetido mientras se guarda: un solo abono y un solo recibo
    if (!method) return setErr('No hay formas de pago activas')
    if (value <= 0) return setErr('Indique el monto del abono')
    if (value > balance) return setErr(`El abono supera el saldo (${formatMoney(balance, money)})`)
    if (targetRec && value > Number(targetRec.balance)) return setErr(`El abono supera el saldo de la cuenta ${targetRec.number}`)
    if (method.requires_reference && !reference.trim()) return setErr(`Indique la referencia del pago con ${method.name}`)
    enCurso.current = true; setBusy(true); setErr(null)
    try {
      const r = await rpc<{ id: string; number: string }>('register_customer_payment', {
        p_company: companyId,
        p_pay: {
          customer_id: customer.id, method_id: method.id, amount: value, reference: reference.trim() || null, notes: notes.trim() || null,
          branch_id: branch?.id ?? null, client_request_id: requestId,
          ...(targetRec ? { allocations: [{ receivable_id: targetRec.id, amount: value }] } : {}),
        },
      })
      toast.success(`Abono ${r.number} registrado`)
      void qc.invalidateQueries({ queryKey: ['cartera'] })
      void qc.invalidateQueries({ queryKey: ['receivables', customer.id] })
      void qc.invalidateQueries({ queryKey: ['customer_credit', customer.id] })
      void qc.invalidateQueries({ queryKey: ['customer_payments'] })
      if (print) await printCustomerPayment(r.id, money).catch((e) => toast.error(friendlyError(e)))
      onDone?.(); onClose()
    } catch (e) { setErr(friendlyError(e)); enCurso.current = false } finally { setBusy(false) }
  }

  return (
    <Modal open title={`Abono de ${customer.name}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button variant="success" loading={busy} onClick={() => void save()}>Registrar abono</Button></>}>
      {credit.isLoading || methods.isLoading ? <Spinner /> : (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded bg-slate-100 p-2"><p className="text-xs text-slate-500">Saldo pendiente</p><b className="text-lg">{formatMoney(balance, money)}</b></div>
            <div className="rounded bg-red-50 p-2"><p className="text-xs text-slate-500">Vencido</p><b className="text-lg text-red-700">{formatMoney(credit.data?.overdue ?? 0, money)}</b></div>
          </div>
          <ErrorBox error={err} />
          <Field label="Forma de pago">{(i) => (
            <Select id={i} value={method?.id ?? ''} onChange={(e) => setMethodId(e.target.value)}>
              {list.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          )}</Field>
          <Field label="Monto" hint={method?.kind === 'efectivo' ? 'El efectivo entra a su turno de caja abierto.' : undefined}>{(i) => (
            <div className="flex gap-2">
              <Input id={i} autoFocus inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <Button type="button" variant="secondary" onClick={() => setAmount(String(targetRec ? targetRec.balance : balance))}>Todo</Button>
            </div>
          )}</Field>
          {method?.requires_reference && <Field label="Referencia / autorización">{(i) => <Input id={i} value={reference} onChange={(e) => setReference(e.target.value)} />}</Field>}
          <Field label="Aplicar a">{(i) => (
            <Select id={i} value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Automático (cuentas más antiguas primero)</option>
              {recs.data?.map((r) => <option key={r.id} value={r.id}>{r.number} · vence {formatDate(r.due_date)} · saldo {formatMoney(r.balance, money)}</option>)}
            </Select>
          )}</Field>
          <Field label="Notas">{(i) => <Textarea id={i} rows={2} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
          <Toggle checked={print} onChange={setPrint} label="Imprimir recibo" />
        </form>
      )}
    </Modal>
  )
}

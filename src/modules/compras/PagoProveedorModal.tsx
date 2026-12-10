import { useState } from 'react'
import { newUuid } from '@/lib/uuid'
import { useQueryClient } from '@tanstack/react-query'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatDate, formatMoney, roundMoney } from '@/lib/money'
import { Button, ErrorBox, Field, Input, Modal, Select, Spinner, Textarea, Toggle, useToast } from '@/components/ui'
import { rpc, usePaymentMethods } from '@/modules/pos/api'
import { useSupplierPayables } from './api'

/** Pago a proveedor. El servidor valida permiso, saldo y efectivo disponible en el turno. */
export function PagoProveedorModal({ supplier, onClose, onDone }: {
  supplier: { id: string; name: string }; onClose: () => void; onDone?: () => void
}) {
  const { companyId, branch, money } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const methods = usePaymentMethods(companyId)
  const payables = useSupplierPayables(supplier.id, false)
  const [requestId] = useState(() => newUuid())
  const [methodId, setMethodId] = useState('')
  const [amount, setAmount] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [target, setTarget] = useState('')
  const [fromRegister, setFromRegister] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const list = (methods.data ?? []).filter((m) => m.status === 'activo' && m.kind !== 'credito')
  const method = list.find((m) => m.id === methodId) ?? list.find((m) => m.kind === 'transferencia') ?? list[0]
  const value = roundMoney(Number(amount.replace(',', '.')) || 0)
  const balance = roundMoney((payables.data ?? []).reduce((s, p) => s + Number(p.balance), 0))
  const targetAp = payables.data?.find((p) => p.id === target)

  async function save() {
    if (!method) return setErr('No hay formas de pago activas')
    if (!branch) return setErr('Seleccione la sucursal activa')
    if (value <= 0) return setErr('Indique el monto del pago')
    if (value > (targetAp ? Number(targetAp.balance) : balance)) return setErr('El pago supera el saldo pendiente')
    if (method.requires_reference && !reference.trim()) return setErr(`Indique la referencia del pago con ${method.name}`)
    setBusy(true); setErr(null)
    try {
      const r = await rpc<{ number: string }>('register_supplier_payment', {
        p_company: companyId,
        p_pay: { supplier_id: supplier.id, branch_id: branch.id, method_id: method.id, amount: value, reference: reference.trim() || null, notes: notes.trim() || null,
          from_register: method.kind === 'efectivo' && fromRegister, payable_id: targetAp?.id ?? null, client_request_id: requestId },
      })
      toast.success(`Pago ${r.number} registrado`)
      for (const k of ['payables', 'supplier_payables', 'supplier_payments', 'purchases', 'open_sessions']) void qc.invalidateQueries({ queryKey: [k] })
      onDone?.(); onClose()
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open title={`Pago a ${supplier.name}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button variant="success" loading={busy} onClick={() => void save()}>Registrar pago</Button></>}>
      {payables.isLoading || methods.isLoading ? <Spinner /> : (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="rounded bg-slate-100 p-2 text-center"><p className="text-xs text-slate-500">Saldo pendiente</p><b className="text-lg">{formatMoney(balance, money)}</b></div>
          <ErrorBox error={err} />
          <Field label="Forma de pago">{(i) => (
            <Select id={i} value={method?.id ?? ''} onChange={(e) => setMethodId(e.target.value)}>
              {list.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          )}</Field>
          <Field label="Monto">{(i) => (
            <div className="flex gap-2">
              <Input id={i} autoFocus inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <Button type="button" variant="secondary" onClick={() => setAmount(String(targetAp ? targetAp.balance : balance))}>Todo</Button>
            </div>
          )}</Field>
          {method?.requires_reference && <Field label="Referencia / número de cheque">{(i) => <Input id={i} value={reference} onChange={(e) => setReference(e.target.value)} />}</Field>}
          {method?.kind === 'efectivo' && <Toggle checked={fromRegister} onChange={setFromRegister} label="Sale del efectivo de mi caja (turno abierto)" />}
          <Field label="Aplicar a">{(i) => (
            <Select id={i} value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Automático (vencen primero)</option>
              {payables.data?.map((p) => <option key={p.id} value={p.id}>{p.number} · vence {formatDate(p.due_date)} · saldo {formatMoney(p.balance, money)}</option>)}
            </Select>
          )}</Field>
          <Field label="Notas">{(i) => <Textarea id={i} rows={2} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
        </form>
      )}
    </Modal>
  )
}

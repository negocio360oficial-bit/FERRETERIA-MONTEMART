import { useState } from 'react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatMoney } from '@/lib/money'
import { Button, ErrorBox, Field, Modal, Textarea, useToast } from '@/components/ui'
import { rpc } from '@/modules/pos/api'
import type { CustomerPayment } from './api'

/** Anulación documentada de un abono (el servidor exige cxc.anular y turno abierto si fue en caja). */
export function VoidPaymentModal({ payment, onClose, onDone }: { payment: CustomerPayment; onClose: () => void; onDone: () => void }) {
  const { money } = useActiveCompany()
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    if (reason.trim().length < 5) return setErr('Indique el motivo (mínimo 5 caracteres)')
    setBusy(true); setErr(null)
    try {
      await rpc('void_customer_payment', { p_payment: payment.id, p_reason: reason.trim() })
      toast.success(`Abono ${payment.number} anulado`)
      onDone(); onClose()
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open title={`Anular abono ${payment.number}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button variant="danger" loading={busy} onClick={() => void save()}>Anular abono</Button></>}>
      <p className="mb-3 text-sm text-slate-600">
        El abono de <b>{formatMoney(payment.amount, money)}</b> quedará anulado y el saldo volverá a las cuentas del cliente. El registro no se borra.
      </p>
      <ErrorBox error={err} />
      <Field label="Motivo de la anulación">{(i) => <Textarea id={i} autoFocus rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
    </Modal>
  )
}

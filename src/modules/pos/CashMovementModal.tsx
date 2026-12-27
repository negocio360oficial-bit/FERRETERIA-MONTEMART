import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { friendlyError } from '@/lib/errors'
import type { MoneySettings } from '@/lib/money'
import { Button, ErrorBox, Field, Input, Modal, Select, useToast } from '@/components/ui'
import { useActiveCompany } from '@/context/CompanyProvider'
import { newUuid } from '@/lib/uuid'
import { rpc, usdReady, usePosSettings } from './api'

export function CashMovementModal({ sessionId, type, onClose }: { sessionId: string; type: 'entrada' | 'salida'; money: MoneySettings; onClose: () => void }) {
  const { companyId } = useActiveCompany()
  const settings = usePosSettings(companyId)
  const [currency, setCurrency] = useState<'NIO' | 'USD'>('NIO')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Llave de esta entrada/salida: si la petición se repite, el servidor no la suma dos veces.
  const [requestId] = useState(() => newUuid())
  const enCurso = useRef(false)
  const toast = useToast()
  const qc = useQueryClient()
  async function save() {
    if (enCurso.current) return // Enter repetido mientras se guarda
    const n = Number(amount.replace(',', '.'))
    if (!Number.isFinite(n) || n <= 0) return setErr('Monto no válido')
    if (reason.trim().length < 3) return setErr('Indique el motivo')
    enCurso.current = true; setBusy(true); setErr(null)
    try {
      await rpc('add_cash_movement', { p_session: sessionId, p_type: type, p_amount: n, p_reason: reason.trim(), p_currency: currency, p_request: requestId })
      toast.success(type === 'entrada' ? 'Entrada de efectivo registrada' : 'Salida de efectivo registrada')
      void qc.invalidateQueries({ queryKey: ['cash_movements'] })
      onClose()
    } catch (e) { setErr(friendlyError(e)) } finally { enCurso.current = false; setBusy(false) }
  }
  return (
    <Modal open title={type === 'entrada' ? 'Entrada de efectivo' : 'Salida de efectivo'} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={() => void save()}>Registrar</Button></>}>
      <ErrorBox error={err} />
      <div className="flex flex-col gap-3">
        {usdReady(settings.data) && (
          <Field label="Moneda">{(id) => (
            <Select id={id} value={currency} onChange={(e) => setCurrency(e.target.value as 'NIO' | 'USD')}>
              <option value="NIO">Córdobas (C$)</option><option value="USD">Dólares (US$)</option>
            </Select>
          )}</Field>
        )}
        <Field label={currency === 'USD' ? 'Monto en dólares (US$)' : 'Monto'}>{(id) => <Input id={id} autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
        <Field label="Motivo">{(id) => <Input id={id} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void save()} />}</Field>
      </div>
    </Modal>
  )
}

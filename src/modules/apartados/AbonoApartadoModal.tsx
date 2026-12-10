import { useState } from 'react'
import { newUuid } from '@/lib/uuid'
import { friendlyError } from '@/lib/errors'
import { addMoney, formatMoney, roundMoney, type MoneySettings } from '@/lib/money'
import { Button, ErrorBox, Input, Modal, Spinner } from '@/components/ui'
import { rpc, usePaymentMethods } from '@/modules/pos/api'
import { paidOf, type Layaway } from './api'

type Result = { paid: number; balance: number; sale_id: string | null }

/** Abono a un apartado; si completa el total, el servidor lo liquida y crea la venta. */
export function AbonoApartadoModal({ companyId, layaway, money, onClose, onDone }: {
  companyId: string; layaway: Layaway; money: MoneySettings; onClose: () => void; onDone: (r: Result) => void
}) {
  const methods = usePaymentMethods(companyId)
  const [requestId] = useState(() => newUuid())
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [refs, setRefs] = useState<Record<string, string>>({})
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const list = (methods.data ?? []).filter((m) => m.status === 'activo' && m.kind !== 'credito')
  const num = (s: string | undefined) => { const n = Number((s ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? roundMoney(n) : 0 }
  const paid = addMoney(list.map((m) => num(amounts[m.id])))
  const balance = roundMoney(Number(layaway.total) - paidOf(layaway))
  const cash = list.find((m) => m.kind === 'efectivo')

  async function save() {
    const payments = list.filter((m) => num(amounts[m.id]) > 0).map((m) => ({ method_id: m.id, amount: num(amounts[m.id]), reference: refs[m.id]?.trim() || null }))
    if (!payments.length) return setErr('Indique el abono')
    if (paid > balance) return setErr(`El abono supera el saldo (${formatMoney(balance, money)})`)
    setBusy(true); setErr(null)
    try {
      onDone(await rpc<Result>('pay_layaway', { p_layaway: layaway.id, p: { payments, client_request_id: requestId } }))
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open title={`Abono al apartado ${layaway.number}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button variant="success" loading={busy} onClick={() => void save()}>{paid === balance && paid > 0 ? 'Liquidar' : 'Registrar abono'}</Button></>}>
      {methods.isLoading ? <Spinner /> : (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded bg-slate-100 p-2"><p className="text-xs text-slate-500">Saldo del apartado</p><b className="text-lg">{formatMoney(balance, money)}</b></div>
            <div className="rounded bg-emerald-50 p-2"><p className="text-xs text-slate-500">Este abono</p><b className="text-lg text-emerald-700">{formatMoney(paid, money)}</b></div>
          </div>
          <ErrorBox error={err} />
          {list.map((m) => (
            <div key={m.id} className="grid grid-cols-[1fr_8rem] items-center gap-2 sm:grid-cols-[1fr_8rem_10rem]">
              <span className="text-sm font-medium">{m.name}</span>
              <Input aria-label={`Abono con ${m.name}`} inputMode="decimal" placeholder="0.00" value={amounts[m.id] ?? ''} onChange={(e) => setAmounts({ ...amounts, [m.id]: e.target.value })} />
              {m.requires_reference && <Input aria-label={`Referencia de ${m.name}`} placeholder="Referencia" value={refs[m.id] ?? ''} onChange={(e) => setRefs({ ...refs, [m.id]: e.target.value })} />}
            </div>
          ))}
          {cash && <Button type="button" variant="secondary" onClick={() => setAmounts({ [cash.id]: String(balance) })}>Liquidar todo en efectivo</Button>}
          <p className="text-xs text-slate-500">Al completar el pago se genera la venta y se entrega la mercancía.</p>
        </form>
      )}
    </Modal>
  )
}

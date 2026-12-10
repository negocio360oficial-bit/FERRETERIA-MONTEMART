import { useMemo, useState } from 'react'
import { friendlyError } from '@/lib/errors'
import { addMoney, formatMoney, roundMoney, type MoneySettings } from '@/lib/money'
import { Button, ErrorBox, Input, Modal, Spinner } from '@/components/ui'
import { rpc, useCustomerCredit, usePaymentMethods, type Customer } from './api'

type Result = { id: string; number: string; total: number; change: number }

/** Cobro: efectivo con cambio y otras formas de pago con referencia. El servidor valida todo. */
export function PaymentModal({ companyId, total, money, sale, customer, canCredit, onClose, onPaid }: {
  companyId: string; total: number; money: MoneySettings; sale: Record<string, unknown>
  customer: Customer | null; canCredit: boolean
  onClose: () => void; onPaid: (r: Result, paid: number) => void
}) {
  // El crédito solo se ofrece con un cliente identificado y permiso; el servidor vuelve a validar límite y permiso.
  const creditAllowed = canCredit && !!customer && !customer.is_default
  const credit = useCustomerCredit(customer?.id, creditAllowed)
  const methods = usePaymentMethods(companyId)
  const [requestId] = useState(() => crypto.randomUUID())
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [refs, setRefs] = useState<Record<string, string>>({})
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const list = (methods.data ?? []).filter((m) => m.status === 'activo' && (m.kind !== 'credito' || creditAllowed))
  const creditMethod = list.find((m) => m.kind === 'credito')
  const cash = list.find((m) => m.kind === 'efectivo')
  const num = (s: string | undefined) => { const n = Number((s ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : 0 }
  const paid = useMemo(() => addMoney(list.map((m) => num(amounts[m.id]))), [list, amounts])
  const change = roundMoney(Math.max(0, paid - total))
  const missing = roundMoney(Math.max(0, total - paid))

  async function pay() {
    const payments = list.filter((m) => num(amounts[m.id]) > 0).map((m) => ({ method_id: m.id, amount: num(amounts[m.id]), reference: refs[m.id] ?? null }))
    if (!payments.length) return setErr('Indique el pago')
    if (missing > 0) return setErr(`Falta por cobrar ${formatMoney(missing, money)}`)
    setBusy(true); setErr(null)
    try {
      const r = await rpc<Result>('create_sale', { p_company: companyId, p_sale: { ...sale, payments, client_request_id: requestId } })
      onPaid({ id: r.id, number: r.number, total: Number(r.total), change: Number(r.change) }, paid)
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }
  const setCash = (v: number) => cash && setAmounts({ ...amounts, [cash.id]: String(v) })
  const allCredit = () => creditMethod && setAmounts({ [creditMethod.id]: String(total) })
  const creditUsed = creditMethod ? num(amounts[creditMethod.id]) : 0
  const overLimit = !!credit.data && creditUsed > Number(credit.data.available)

  return (
    <Modal open title="Cobrar" onClose={onClose} size="lg"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar (Esc)</Button><Button variant="success" loading={busy} onClick={() => void pay()}>Cobrar (Enter)</Button></>}>
      <div onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void pay() } }}>
        <p className="text-center text-sm text-slate-500">TOTAL A COBRAR</p>
        <p className="text-center text-5xl font-black text-sky-800">{formatMoney(total, money)}</p>
        <ErrorBox error={err} />
        {creditMethod && credit.data && (
          <div className={`mt-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded border p-2 text-sm sm:grid-cols-4 ${overLimit || Number(credit.data.overdue) > 0 ? 'border-amber-300 bg-amber-50' : 'border-sky-200 bg-sky-50'}`}>
            <span>Límite: <b>{formatMoney(credit.data.credit_limit, money)}</b></span>
            <span>Saldo: <b>{formatMoney(credit.data.balance, money)}</b></span>
            <span>Disponible: <b>{formatMoney(credit.data.available, money)}</b></span>
            <span className={Number(credit.data.overdue) > 0 ? 'font-bold text-red-700' : ''}>Vencido: {formatMoney(credit.data.overdue, money)}</span>
            {overLimit && <span className="col-span-full text-amber-800">El crédito supera el disponible: solo se aprobará si usted tiene permiso para autorizar el exceso.</span>}
          </div>
        )}
        {methods.isLoading ? <Spinner /> : (
          <div className="mt-4 flex flex-col gap-2">
            {list.map((m, i) => (
              <div key={m.id} className="grid grid-cols-[8rem_1fr_1fr] items-center gap-2">
                <span className="text-sm font-medium">{m.name}</span>
                <Input autoFocus={i === 0} inputMode="decimal" placeholder="0.00" value={amounts[m.id] ?? ''} onFocus={(e) => e.target.select()}
                  onChange={(e) => setAmounts({ ...amounts, [m.id]: e.target.value })} />
                {m.requires_reference ? <Input placeholder="Referencia / autorización" value={refs[m.id] ?? ''} onChange={(e) => setRefs({ ...refs, [m.id]: e.target.value })} /> : <span />}
              </div>
            ))}
            {cash && (
              <div className="flex flex-wrap gap-1">
                <Button variant="secondary" onClick={() => setCash(total)}>Exacto</Button>
                {creditMethod && <Button variant="secondary" onClick={allCredit}>Todo a crédito</Button>}
                {[50, 100, 200, 500, 1000].filter((v) => v >= total / 5).map((v) => <Button key={v} variant="secondary" onClick={() => setCash(v)}>{formatMoney(v, money)}</Button>)}
              </div>
            )}
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              <div className="rounded bg-slate-100 p-2"><p className="text-xs text-slate-500">Recibido</p><b>{formatMoney(paid, money)}</b></div>
              <div className="rounded bg-amber-50 p-2"><p className="text-xs text-slate-500">Falta</p><b className="text-amber-700">{formatMoney(missing, money)}</b></div>
              <div className="rounded bg-emerald-50 p-2"><p className="text-xs text-slate-500">Cambio</p><b className="text-2xl text-emerald-700">{formatMoney(change, money)}</b></div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

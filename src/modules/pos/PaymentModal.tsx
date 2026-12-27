import { useEffect, useMemo, useRef, useState } from 'react'
import { newUuid } from '@/lib/uuid'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { addMoney, formatMoney, roundMoney, type MoneySettings } from '@/lib/money'
import { Button, ErrorBox, Input, Modal, Spinner } from '@/components/ui'
import { nioToUsdCeil, rateIsStale, rpc, USD, usdReady, usdToNio, useCustomerCredit, usePaymentMethods, type Customer, type PosSettings } from './api'

type Result = { id: string; number: string; total: number; change: number; paid?: number }

/**
 * Cobro: efectivo en córdobas o dólares con cambio en córdobas, y otras formas de pago con referencia.
 * Los dólares se escriben en US$ y se convierten con el tipo de cambio del día; el servidor repite la conversión y valida todo.
 */
export function PaymentModal({ companyId, total, money, sale, customer, canCredit, settings, onClose, onPaid }: {
  companyId: string; total: number; money: MoneySettings; sale: Record<string, unknown>
  customer: Customer | null; canCredit: boolean; settings: PosSettings | undefined
  onClose: () => void; onPaid: (r: Result, paid: number) => void
}) {
  // El crédito solo se ofrece con un cliente identificado y permiso; el servidor vuelve a validar límite y permiso.
  const creditAllowed = canCredit && !!customer && !customer.is_default
  const credit = useCustomerCredit(customer?.id, creditAllowed)
  const methods = usePaymentMethods(companyId, { withUsd: true })
  const rate = usdReady(settings) ? settings.usd_rate : null
  const { timezone } = useActiveCompany()
  const [now] = useState(() => new Date())
  const rateStale = rateIsStale(settings?.usd_rate_updated_at, timezone, now)
  const [requestId] = useState(() => newUuid())
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [refs, setRefs] = useState<Record<string, string>>({})
  const [err, setErr] = useState<string | null>(null)
  // El mensaje está arriba del formulario: si el cajero bajó hasta el botón Cobrar, se lo mostramos.
  const errRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (err) errRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [err])
  const [busy, setBusy] = useState(false)
  const enCurso = useRef(false)
  const list = (methods.data ?? []).filter((m) => m.status === 'activo' && (m.kind !== 'credito' || creditAllowed) && (m.currency !== 'USD' || !!rate))
  const creditMethod = list.find((m) => m.kind === 'credito')
  const cash = list.find((m) => m.kind === 'efectivo' && m.currency === 'NIO')
  const usd = list.find((m) => m.currency === 'USD')
  const num = (s: string | undefined) => { const n = Number((s ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? roundMoney(n) : 0 }
  /** Equivalente en córdobas de lo escrito en cada forma de pago. */
  const nio = (m: { id: string; currency: string }) => (m.currency === 'USD' && rate ? usdToNio(num(amounts[m.id]), rate) : num(amounts[m.id]))
  const paid = useMemo(() => addMoney(list.map(nio)), [list, amounts, rate]) // eslint-disable-line react-hooks/exhaustive-deps
  const change = roundMoney(Math.max(0, paid - total))
  const missing = roundMoney(Math.max(0, total - paid))

  async function pay() {
    if (enCurso.current) return // Enter repetido mientras se cobra: una sola venta y un solo ticket
    const payments = list.filter((m) => num(amounts[m.id]) > 0).map((m) => m.currency === 'USD'
      ? { method_id: m.id, foreign_amount: num(amounts[m.id]), reference: null }
      : { method_id: m.id, amount: num(amounts[m.id]), reference: refs[m.id] ?? null })
    if (!payments.length) return setErr('Indique el pago')
    if (missing > 0) return setErr(`Falta por cobrar ${formatMoney(missing, money)}`)
    enCurso.current = true; setBusy(true); setErr(null)
    try {
      const r = await rpc<Result>('create_sale', { p_company: companyId, p_sale: { ...sale, payments, client_request_id: requestId } })
      onPaid({ id: r.id, number: r.number, total: Number(r.total), change: Number(r.change) }, r.paid != null ? Number(r.paid) : paid)
    } catch (e) { setErr(friendlyError(e)); enCurso.current = false } finally { setBusy(false) }
  }
  const setCash = (v: number) => cash && setAmounts({ ...amounts, [cash.id]: String(v) })
  /** Dólares justos para lo que falta (sin contar lo ya escrito en dólares). */
  const exactUsd = () => {
    if (!usd || !rate) return
    const others = addMoney(list.filter((m) => m.id !== usd.id).map(nio))
    setAmounts({ ...amounts, [usd.id]: String(nioToUsdCeil(Math.max(0, roundMoney(total - others)), rate)) })
  }
  const allCredit = () => creditMethod && setAmounts({ [creditMethod.id]: String(total) })
  const creditUsed = creditMethod ? num(amounts[creditMethod.id]) : 0
  const overLimit = !!credit.data && creditUsed > Number(credit.data.available)

  return (
    <Modal open title="Cobrar" onClose={onClose} size="lg"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar (Esc)</Button><Button variant="success" loading={busy} onClick={() => void pay()}>Cobrar (Enter)</Button></>}>
      <div onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void pay() } }}>
        <p className="text-center text-sm text-slate-500">TOTAL A COBRAR</p>
        <p className="text-center text-5xl font-black text-sky-800">{formatMoney(total, money)}</p>
        {rate && usd && (
          <p className="text-center text-sm text-slate-600">
            En dólares: <b className="text-base text-emerald-800">{formatMoney(nioToUsdCeil(total, rate), USD)}</b> · tipo de cambio {formatMoney(rate, money)} por US$1
            {rateStale && <span className="block font-medium text-amber-700">El tipo de cambio no se ha actualizado hoy; avise al supervisor si cambió.</span>}
          </p>
        )}
        <div ref={errRef}><ErrorBox error={err} /></div>
        {creditMethod && credit.data && (
          <div className={`mt-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded border p-2 text-sm sm:grid-cols-4 ${overLimit || Number(credit.data.overdue) > 0 ? 'border-amber-300 bg-amber-50' : 'border-sky-200 bg-sky-50'}`}>
            <span>Límite: <b>{formatMoney(credit.data.credit_limit, money)}</b></span>
            <span>Saldo: <b>{formatMoney(credit.data.balance, money)}</b></span>
            <span>Disponible: <b>{formatMoney(credit.data.available, money)}</b></span>
            <span className={Number(credit.data.overdue) > 0 ? 'font-bold text-red-700' : ''}>Vencido: {formatMoney(credit.data.overdue, money)}</span>
            {overLimit && <span className="col-span-full text-amber-800">El crédito supera el disponible: solo se aprobará si usted tiene permiso para autorizar el exceso.</span>}
            {credit.data.blocked && (
              <span className="col-span-full font-medium text-red-700">
                Cliente con facturas vencidas ({formatMoney(credit.data.blocked_amount, money)}): debe ponerse al día. Solo quien puede autorizar excesos de crédito puede venderle a crédito.
              </span>
            )}
          </div>
        )}
        {methods.isLoading ? <Spinner /> : (
          <div className="mt-4 flex flex-col gap-2">
            {list.map((m, i) => (
              <div key={m.id} className="grid grid-cols-[8rem_1fr_1fr] items-center gap-2">
                <span className="text-sm font-medium">{m.name}{m.currency === 'USD' && <span className="block text-xs font-normal text-slate-500">escriba los US$ recibidos</span>}</span>
                <Input autoFocus={i === 0} inputMode="decimal" placeholder={m.currency === 'USD' ? 'US$ 0.00' : '0.00'} value={amounts[m.id] ?? ''} onFocus={(e) => e.target.select()}
                  aria-label={m.name} onChange={(e) => setAmounts({ ...amounts, [m.id]: e.target.value })} />
                {m.currency === 'USD'
                  ? <span className="text-sm text-slate-600">{num(amounts[m.id]) > 0 ? <>= <b>{formatMoney(nio(m), money)}</b></> : `× ${formatMoney(rate, money)}`}</span>
                  : m.requires_reference ? <Input placeholder="Referencia / autorización" value={refs[m.id] ?? ''} onChange={(e) => setRefs({ ...refs, [m.id]: e.target.value })} /> : <span />}
              </div>
            ))}
            {cash && (
              <div className="flex flex-wrap gap-1">
                <Button variant="secondary" onClick={() => setCash(total)}>Exacto</Button>
                {usd && rate && <Button variant="secondary" onClick={exactUsd}>Exacto en dólares</Button>}
                {creditMethod && <Button variant="secondary" onClick={allCredit}>Todo a crédito</Button>}
                {[50, 100, 200, 500, 1000].filter((v) => v >= total / 5).map((v) => <Button key={v} variant="secondary" onClick={() => setCash(v)}>{formatMoney(v, money)}</Button>)}
              </div>
            )}
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              <div className="rounded bg-slate-100 p-2"><p className="text-xs text-slate-500">Recibido</p><b>{formatMoney(paid, money)}</b></div>
              <div className="rounded bg-amber-50 p-2"><p className="text-xs text-slate-500">Falta</p><b className="text-amber-700">{formatMoney(missing, money)}</b></div>
              <div className="rounded bg-emerald-50 p-2"><p className="text-xs text-slate-500">Cambio</p><b className="text-2xl text-emerald-700">{formatMoney(change, money)}</b></div>
            </div>
            {usd && rate && num(amounts[usd.id]) > 0 && change > 0 && (
              <p className="text-center text-sm font-medium text-emerald-800">El cambio se entrega en córdobas: {formatMoney(change, money)}</p>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}

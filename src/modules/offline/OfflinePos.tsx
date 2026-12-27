// Punto de venta sin conexión: vende de contado con la copia guardada en la computadora.
// Cada venta se guarda aquí antes de imprimirse y se envía sola al volver el internet.
import { useMemo, useRef, useState } from 'react'
import { CloudOff, Minus, Plus, Printer, RefreshCw, Trash2, WifiOff } from 'lucide-react'
import { Button, ErrorBox, Input, Modal } from '@/components/ui'
import { formatDateTime, formatMoney, roundMoney } from '@/lib/money'
import { newUuid } from '@/lib/uuid'
import { nioToUsdCeil, usdToNio, USD } from '@/modules/pos/api'
import { printHtml, printProvisionalCut, saleTicketHtml } from '@/modules/pos/ticket'
import { queVuelva } from '@/lib/servidor'
import { checkNow } from './connectivity'
import {
  availableFor, checkPayments, daysLeft, localStock, nextOfflineNumber, offlineTotals, parseQuery, priceCart, provisionalCut,
  searchProducts, taxOn, type OfflineLine, type OfflinePayment, type OfflineSale, type Snapshot, type SnapProduct,
} from './logic'
import { getSeq, putSale, setSeq } from './storage'
import { useOfflineSales } from './sync'

const money = { symbol: 'C$', decimals: 2 }
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Managua' })

export function OfflinePos({ snap, onExit }: { snap: Snapshot; onExit?: () => void }) {
  const sales = useOfflineSales()
  const byId = useMemo(() => new Map(snap.products.map((p) => [p.id, p])), [snap])
  const stock = useMemo(() => localStock(snap.products, sales.filter((s) => s.company_id === snap.company_id), snap.taken_at), [snap, sales])
  const [lines, setLines] = useState<OfflineLine[]>([])
  const [q, setQ] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [taxBox, setTaxBox] = useState(snap.settings.tax_default_on)
  const [paying, setPaying] = useState(false)
  const [last, setLast] = useState<OfflineSale | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const applyTax = taxOn(snap.settings.tax_mode, taxBox)
  const priced = useMemo(() => priceCart(lines, byId, snap.promos, today()), [lines, byId, snap.promos])
  const totals = offlineTotals(priced, snap.settings.prices_include_tax, applyTax)
  const pendingAll = sales.filter((s) => s.status === 'pendiente').length
  const cut = provisionalCut(sales, snap.session.id)
  const parsed = parseQuery(q)
  const found = searchProducts(snap.products, parsed.text)

  function add(p: SnapProduct, qty: number) {
    setErr(null)
    if (p.price == null) return setErr(`${p.code} no tiene precio de venta`)
    if (!p.allow_decimals && qty !== Math.trunc(qty)) return setErr(`${p.code} se vende en ${p.unit_code} (solo cantidades enteras)`)
    const free = snap.settings.allow_negative_stock ? Infinity : availableFor(p, stock, lines, byId)
    if (qty > free) return setErr(`Sin existencia suficiente de ${p.code} en esta computadora: quedan ${free}`)
    setLines((ls) => {
      const i = ls.findIndex((l) => l.product_id === p.id)
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, quantity: roundMoney(l.quantity + qty, 3) } : l))
      return [...ls, { product_id: p.id, code: p.code, name: p.name, unit_code: p.unit_code, quantity: qty, unit_price: Number(p.price), list_price: Number(p.price), tax_rate: Number(p.tax_rate) }]
    })
    setQ(''); searchRef.current?.focus()
  }
  function step(i: number, d: number) {
    const l = lines[i]
    if (d > 0) { const p = byId.get(l.product_id); if (p) add(p, d); return }
    setLines((ls) => ls.flatMap((x, j) => (j !== i ? [x] : x.quantity + d <= 0 ? [] : [{ ...x, quantity: roundMoney(x.quantity + d, 3) }])))
  }
  function onEnter() {
    if (!parsed.text) return
    const p = found.exact ?? (found.list.length === 1 ? found.list[0] : null)
    if (p) add(p, parsed.qty)
    else if (!found.list.length) setErr(`No se encontró «${parsed.text}» en la copia guardada`)
  }

  async function save(payments: OfflinePayment[], paid: number, change: number) {
    const local = await getSeq(snap.session.register_id)
    const { seq, number } = nextOfflineNumber(snap.session.register_code, local, snap.offline_seq[snap.session.register_id] ?? 0)
    const sale: OfflineSale = {
      offline_id: newUuid(), offline_number: number, company_id: snap.company_id, branch_id: snap.branch_id, session_id: snap.session.id,
      register_code: snap.session.register_code, user_id: snap.user_id, user_label: snap.user_label, sold_at: new Date().toISOString(),
      apply_tax: applyTax, usd_rate: snap.settings.usd_rate, lines: priced, payments,
      totals: { subtotal: totals.subtotal, tax: totals.tax, total: totals.total, paid, change, items: totals.items }, status: 'pendiente',
    }
    // Primero se guarda (si se va la luz al imprimir, la venta no se pierde).
    await setSeq(snap.session.register_id, seq)
    await putSale(sale)
    setLast(sale); setLines([]); setPaying(false)
    print(sale)
  }
  function print(s: OfflineSale) {
    const pm = new Map(snap.methods.map((m) => [m.id, m]))
    printHtml(saleTicketHtml(snap.header, {
      number: s.offline_number, registers: { code: s.register_code }, created_at: s.sold_at, customer_name: snap.customer.name,
      doc_type: 'ticket', status: 'completada', subtotal: s.totals.subtotal, tax_total: s.totals.tax, total: s.totals.total, discount_total: 0,
      change_amount: s.totals.change,
      sale_items: s.lines.map((l, i) => ({ line_no: i + 1, code: l.code, description: l.name, quantity: l.quantity, unit_price: l.unit_price,
        discount_amount: 0, line_total: roundMoney(l.unit_price * l.quantity), unit_code: l.unit_code })),
      sale_payments: s.payments.map((p) => ({ amount: p.amount, reference: p.reference ?? null, kind: p.kind, currency: p.currency,
        foreign_amount: p.foreign_amount ?? null, exchange_rate: p.currency === 'USD' ? s.usd_rate : null, payment_methods: { name: pm.get(p.method_id)?.name ?? p.name } })),
    }, { full_name: s.user_label }, money, { offline: true }))
  }
  function printCut() {
    printProvisionalCut(snap.header, {
      session: snap.session.number, register: snap.session.register_code, cashier: snap.user_label, openedAt: snap.session.opened_at,
      now: new Date().toISOString(), ...cut, expectedBefore: snap.summary?.expected_cash ?? null,
    }, money)
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-amber-600 px-4 py-2 text-white">
        <WifiOff className="size-6" />
        <div className="flex-1">
          <p className="text-lg font-bold">SIN CONEXIÓN · Ventas de contado</p>
          <p className="text-sm">Las ventas se guardan en esta computadora y se envían solas cuando vuelva {queVuelva}.</p>
        </div>
        <div className="text-right text-sm">
          <p><b>{snap.session.register_code}</b> · Turno {snap.session.number} · {snap.user_label}</p>
          <p>Pendientes de enviar: <b role="status" aria-label="Ventas pendientes de enviar">{pendingAll}</b> · copia del {formatDateTime(snap.taken_at)} (quedan {daysLeft(snap)} días)</p>
        </div>
        <Button variant="secondary" icon={<RefreshCw className="size-4" />} onClick={() => void checkNow()}>Revisar conexión</Button>
      </header>
      {onExit && (
        <div className="flex flex-wrap items-center gap-3 bg-emerald-600 px-4 py-2 text-white">
          <p className="flex-1 font-medium">Volvió {queVuelva}. Las ventas guardadas se están enviando solas.</p>
          <Button variant="secondary" disabled={lines.length > 0} onClick={onExit}>{lines.length ? 'Termine la venta para volver' : 'Volver al sistema normal'}</Button>
        </div>
      )}

      <main className="grid flex-1 gap-3 p-3 lg:grid-cols-[1fr_22rem]">
        <section className="flex flex-col gap-2 rounded-lg bg-white p-3 shadow-sm">
          <ErrorBox error={err} />
          <Input ref={searchRef} autoFocus placeholder="Escanee o escriba el código / nombre (Ej. 3*MART-16)" value={q} aria-label="Buscar producto"
            onChange={(e) => { setQ(e.target.value); setErr(null) }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter() } }} />
          {parsed.text && found.list.length > 0 && !found.exact && (
            <ul className="max-h-64 overflow-auto rounded border text-sm">
              {found.list.map((p) => (
                <li key={p.id}><button type="button" className="flex w-full justify-between gap-2 px-3 py-1.5 text-left hover:bg-sky-50" onClick={() => add(p, parsed.qty)}>
                  <span><b>{p.code}</b> · {p.name}</span>
                  <span className="text-slate-500">{formatMoney(p.price, money)} · {p.is_service ? 'servicio' : `quedan ${availableFor(p, stock, lines, byId)}`}</span>
                </button></li>
              ))}
            </ul>
          )}
          <table className="w-full text-sm">
            <thead className="bg-sky-900 text-left text-white"><tr><th className="p-2">Código</th><th>Producto</th><th className="text-center">Cant.</th><th className="text-right">Precio</th><th className="p-2 text-right">Importe</th><th /></tr></thead>
            <tbody>
              {priced.map((l, i) => (
                <tr key={l.product_id} className="border-b">
                  <td className="p-2 font-medium">{l.code}</td>
                  <td>{l.name}{l.promo && <span className="block text-xs text-emerald-700">Promoción: {l.promo}</span>}</td>
                  <td className="text-center">
                    <span className="inline-flex items-center gap-1">
                      <button type="button" aria-label={`Quitar uno de ${l.code}`} className="rounded border p-0.5" onClick={() => step(i, -1)}><Minus className="size-3" /></button>
                      <b className="w-10 text-center">{l.quantity}</b>
                      <button type="button" aria-label={`Agregar uno de ${l.code}`} className="rounded border p-0.5" onClick={() => step(i, 1)}><Plus className="size-3" /></button>
                    </span>
                  </td>
                  <td className="text-right">{formatMoney(l.unit_price, money)}</td>
                  <td className="p-2 text-right font-medium">{formatMoney(roundMoney(l.unit_price * l.quantity), money)}</td>
                  <td><button type="button" aria-label={`Eliminar ${l.code}`} className="p-1 text-red-600" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button></td>
                </tr>
              ))}
              {!priced.length && <tr><td colSpan={6} className="p-8 text-center text-slate-400">Escanee un producto para comenzar</td></tr>}
            </tbody>
          </table>
        </section>

        <aside className="flex flex-col gap-3">
          <div className="rounded-lg bg-white p-3 text-sm shadow-sm">
            <p className="flex justify-between"><span>Artículos</span><b>{totals.items}</b></p>
            <p className="flex justify-between"><span>Subtotal</span><b>{formatMoney(totals.subtotal, money)}</b></p>
            <p className="flex justify-between"><span>IVA</span><b>{formatMoney(totals.tax, money)}</b></p>
            {snap.settings.tax_mode === 'opcional' && (
              <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={taxBox} onChange={(e) => setTaxBox(e.target.checked)} /> Cobrar IVA en esta venta</label>
            )}
            <p className="mt-1 text-xs text-slate-500">Cliente: {snap.customer.name} · solo contado</p>
          </div>
          <div className="rounded-lg bg-sky-900 p-4 text-right text-white"><p className="text-sm">TOTAL</p><p className="text-4xl font-black">{formatMoney(totals.total, money)}</p></div>
          <Button variant="success" disabled={!priced.length} onClick={() => setPaying(true)}>COBRAR</Button>
          {last && (
            <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm">
              <p>Venta guardada: <b>{last.offline_number}</b></p>
              <p>Cambio: <b className="text-lg">{formatMoney(last.totals.change, money)}</b></p>
              <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => print(last)}>Reimprimir ticket</Button>
            </div>
          )}
          <div className="rounded-lg bg-white p-3 text-sm shadow-sm">
            <p className="font-medium"><CloudOff className="mr-1 inline size-4" />Este turno sin conexión</p>
            <p>{cut.count} ventas · {formatMoney(cut.total, money)}</p>
            <Button variant="secondary" icon={<Printer className="size-4" />} onClick={printCut}>Corte provisional</Button>
            <p className="mt-1 text-xs text-slate-500">El corte oficial se hace cuando vuelva {queVuelva}.</p>
          </div>
        </aside>
      </main>

      {paying && <OfflinePayment snap={snap} total={totals.total} onClose={() => setPaying(false)} onPaid={(p, paid, ch) => save(p, paid, ch)} />}
    </div>
  )
}

function OfflinePayment({ snap, total, onClose, onPaid }: {
  snap: Snapshot; total: number; onClose: () => void; onPaid: (p: OfflinePayment[], paid: number, change: number) => Promise<void>
}) {
  const rate = snap.settings.usd_enabled && snap.settings.usd_rate ? snap.settings.usd_rate : null
  const list = snap.methods.filter((m) => m.currency !== 'USD' || !!rate)
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [refs, setRefs] = useState<Record<string, string>>({})
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const enCurso = useRef(false)
  const num = (s?: string) => { const n = Number((s ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? roundMoney(n) : 0 }
  const pays: OfflinePayment[] = list.map((m) => ({ method_id: m.id, name: m.name, kind: m.kind, currency: m.currency,
    amount: m.currency === 'USD' ? 0 : num(amounts[m.id]), foreign_amount: m.currency === 'USD' ? num(amounts[m.id]) : null, reference: refs[m.id] || null }))
  const paid = roundMoney(pays.reduce((t, p) => t + (p.currency === 'USD' && rate ? usdToNio(p.foreign_amount ?? 0, rate) : p.amount), 0))
  const cash = list.find((m) => m.kind === 'efectivo' && m.currency === 'NIO')

  async function pay() {
    if (enCurso.current) return // Enter repetido mientras se guarda: una sola venta, un solo número
    for (const m of list) if (m.requires_reference && num(amounts[m.id]) > 0 && !refs[m.id]?.trim()) return setErr(`Indique la referencia del pago con ${m.name}`)
    const r = checkPayments(total, pays, rate)
    if ('error' in r && r.error) return setErr(r.error)
    if (!('payments' in r) || !r.payments) return
    enCurso.current = true; setBusy(true)
    try { await onPaid(r.payments, r.paid, r.change) } catch (e) { enCurso.current = false; setErr(`No se pudo guardar la venta en esta computadora: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  return (
    <Modal open title="Cobrar (sin conexión)" onClose={onClose} size="lg"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button variant="success" loading={busy} onClick={() => void pay()}>Cobrar</Button></>}>
      <div onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void pay() } }}>
        <p className="text-center text-sm text-slate-500">TOTAL A COBRAR</p>
        <p className="text-center text-5xl font-black text-sky-800">{formatMoney(total, money)}</p>
        {rate && <p className="text-center text-sm text-slate-600">En dólares: <b>{formatMoney(nioToUsdCeil(total, rate), USD)}</b> · tipo de cambio guardado {formatMoney(rate, money)}</p>}
        <ErrorBox error={err} />
        <div className="mt-4 flex flex-col gap-2">
          {list.map((m, i) => (
            <div key={m.id} className="grid grid-cols-[8rem_1fr_1fr] items-center gap-2">
              <span className="text-sm font-medium">{m.name}{m.currency === 'USD' && <span className="block text-xs font-normal text-slate-500">escriba los US$ recibidos</span>}</span>
              <Input autoFocus={i === 0} inputMode="decimal" aria-label={m.name} placeholder={m.currency === 'USD' ? 'US$ 0.00' : '0.00'} value={amounts[m.id] ?? ''}
                onFocus={(e) => e.target.select()} onChange={(e) => setAmounts({ ...amounts, [m.id]: e.target.value })} />
              {m.requires_reference ? <Input placeholder="Referencia / autorización" value={refs[m.id] ?? ''} onChange={(e) => setRefs({ ...refs, [m.id]: e.target.value })} /> : <span />}
            </div>
          ))}
          {cash && <div><Button variant="secondary" onClick={() => setAmounts({ ...amounts, [cash.id]: String(total) })}>Exacto</Button></div>}
          <div className="mt-2 grid grid-cols-3 gap-2 text-center">
            <div className="rounded bg-slate-100 p-2"><p className="text-xs text-slate-500">Recibido</p><b>{formatMoney(paid, money)}</b></div>
            <div className="rounded bg-amber-50 p-2"><p className="text-xs text-slate-500">Falta</p><b className="text-amber-700">{formatMoney(Math.max(0, roundMoney(total - paid)), money)}</b></div>
            <div className="rounded bg-emerald-50 p-2"><p className="text-xs text-slate-500">Cambio</p><b className="text-2xl text-emerald-700">{formatMoney(Math.max(0, roundMoney(paid - total)), money)}</b></div>
          </div>
        </div>
      </div>
    </Modal>
  )
}

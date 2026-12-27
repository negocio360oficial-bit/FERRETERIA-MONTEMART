import { supabase } from '@/lib/supabase'
import { formatDate, formatDateTime, formatMoney, type MoneySettings } from '@/lib/money'
import { displayLogin } from '@/lib/usuario'

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const qty = (n: number) => (Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(3).replace(/0+$/, ''))

export type Header = { company: Record<string, string | null>; branch: Record<string, string | null>; settings: Record<string, unknown> }

export async function loadHeader(companyId: string, branchId: string): Promise<Header> {
  const [c, b, s] = await Promise.all([
    supabase.from('companies').select('name,legal_name,tax_id,address,phone,logo_url').eq('id', companyId).single(),
    supabase.from('branches').select('name,address,phone').eq('id', branchId).single(),
    supabase.from('company_settings').select('ticket_header,ticket_footer,ticket_width_mm,fiscal_notes,timezone').eq('company_id', companyId).single(),
  ])
  for (const r of [c, b, s]) if (r.error) throw r.error
  const company: Record<string, string | null> = c.data ?? {}
  company.logo_data = await logoIncrustado(logoSrc(company.logo_url))
  return { company, branch: b.data ?? {}, settings: s.data ?? {} }
}

/** Logo ya descargado (data: URL), por dirección: el ticket se imprime sin esperar a la red. */
const logos = new Map<string, Promise<string | null>>()
export function logoIncrustado(url: string): Promise<string | null> {
  let p = logos.get(url)
  if (!p) {
    p = (async () => {
      try {
        const ctrl = new AbortController()
        const t = setTimeout(() => ctrl.abort(), 8000)
        const res = await fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(t))
        if (!res.ok) return null
        const blob = await res.blob()
        if (blob.size > 512 * 1024 || !/^image\//.test(blob.type)) return null
        return await new Promise<string | null>((ok) => {
          const r = new FileReader()
          r.onload = () => ok(typeof r.result === 'string' ? r.result : null)
          r.onerror = () => ok(null)
          r.readAsDataURL(blob)
        })
      } catch { return null }
    })()
    logos.set(url, p)
    void p.then((v) => { if (v == null) logos.delete(url) }) // sin red: se reintenta la próxima vez
  }
  return p
}

const USD_FMT: MoneySettings = { symbol: 'US$', decimals: 2 }
const STARS = '<div class="stars">********************************************************************</div>'
/** Compara textos sin tildes, mayúsculas ni espacios extra. */
export const norm = (t: unknown) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase()
const logoUrl = () => new URL('./brand/logo-ticket.svg', window.location.href).href
const logoSrc = (u: string | null | undefined) => (/^https?:\/\//.test(u ?? '') ? u! : logoUrl())

function frame(h: Header, title: string, body: string) {
  const w = Number(h.settings.ticket_width_mm) === 58 ? 58 : 80
  const addr = h.branch.address || h.company.address
  const phone = h.branch.phone || h.company.phone
  // Sin repetir: si la razón social o el encabezado dicen lo mismo que el nombre
  // (con o sin tildes), se imprime una sola vez.
  const seen = new Set<string>()
  const once = (t: string | null | undefined) => {
    const k = norm(t)
    if (!k || seen.has(k)) return false
    seen.add(k); return true
  }
  const name = once(h.company.name) ? h.company.name : null
  const legal = once(h.company.legal_name) ? h.company.legal_name : null
  const headerLines = String(h.settings.ticket_header ?? '').split('\n').filter((l) => once(l))
  const head = [
    `<div class="c"><img class="logo" src="${esc(/^data:image\//.test(h.company.logo_data ?? '') ? h.company.logo_data : logoSrc(h.company.logo_url))}" alt=""></div>`,
    STARS,
    name ? `<div class="c b">${esc(name)}</div>` : '',
    legal ? `<div class="c">${esc(legal)}</div>` : '',
    h.company.tax_id ? `<div class="c">RUC: ${esc(h.company.tax_id)}</div>` : '',
    addr ? `<div class="c">${esc(addr)}</div>` : '',
    phone ? `<div class="c">TEL.: ${esc(phone)}</div>` : '',
    headerLines.length ? `<div class="c pre">${esc(headerLines.join('\n'))}</div>` : '',
    STARS,
  ].join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: ${w}mm auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body { margin: 0; width: ${w - 4}mm; font: ${w === 58 ? 12 : 13.5}px/1.3 "Courier New", monospace; color: #000; text-transform: uppercase; }
    .c { text-align: center; } .r { text-align: right; } .b { font-weight: bold; } .pre { white-space: pre-wrap; }
    .logo { width: 82%; max-height: 26mm; object-fit: contain; margin: 0 auto 2px; display: block; }
    .stars { overflow: hidden; white-space: nowrap; letter-spacing: 1px; margin: 2px 0; }
    hr { border: 0; border-top: 1px dashed #000; margin: 3px 0; }
    table { width: 100%; border-collapse: collapse; } td, th { vertical-align: top; padding: 0; font-weight: normal; }
    .grand td { font-weight: bold; font-size: 1.1em; padding-top: 2px; }
    .sign { margin-top: 12mm; border-top: 1px solid #000; text-align: center; padding-top: 2px; }
  </style></head><body>${head}${body}</body></html>`
}

export function printHtml(html: string) {
  const f = document.createElement('iframe')
  f.setAttribute('aria-hidden', 'true')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(f)
  const doc = f.contentDocument!
  doc.open(); doc.write(html); doc.close()
  const imgs = Array.from(doc.images)
  const ready = Promise.all(imgs.map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = i.onerror = () => r(null) }))))
  void Promise.race([ready, new Promise((r) => setTimeout(r, 4000))]).then(() => setTimeout(() => {
    f.contentWindow!.focus()
    f.contentWindow!.print()
    setTimeout(() => f.remove(), 2000)
  }, 100))
}

type Item = { code: string; description: string; quantity: number; unit_price: number; discount_amount: number; line_total: number; unit_code: string }

function itemsHtml(items: Item[], money: MoneySettings) {
  return `<hr><table>
    <tr><td colspan="3">NOMBRE DE ARTÍCULO</td></tr>
    <tr><td>CANT</td><td class="r">|PRECIO UNIT|</td><td class="r">IMPORTE</td></tr></table><hr>
    <table>${items.map((i) => `
    <tr><td colspan="3">${esc(i.description)}</td></tr>
    <tr><td class="r" style="width:22%">${qty(i.quantity)}</td><td class="r">${formatMoney(i.unit_price, money)}</td><td class="r">${formatMoney(Number(i.line_total) + Number(i.discount_amount), money)}</td></tr>
    ${Number(i.discount_amount) > 0 ? `<tr><td></td><td class="r">DESC.</td><td class="r">-${formatMoney(i.discount_amount, money)}</td></tr>` : ''}`).join('')}</table><hr>`
}


/** HTML del ticket de venta (separado de la consulta para poder previsualizarlo). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function saleTicketHtml(h: Header, sale: any, cashier: { full_name?: string; email?: string } | null, money: MoneySettings, opts: { copy?: boolean; offline?: boolean } = {}) {
  const tz = String(h.settings.timezone ?? 'America/Managua')
  const items = [...(sale.sale_items as Item[] & { line_no: number }[])].sort((a, b) => a.line_no - b.line_no)
  const pays = sale.sale_payments as Array<{ amount: number; reference: string | null; kind?: string; currency?: string; foreign_amount?: number | null; exchange_rate?: number | null; payment_methods: { name: string } | null }>
  const credit = pays.some((p) => p.kind === 'credito')
  const ar = (Array.isArray(sale.accounts_receivable) ? sale.accounts_receivable[0] : sale.accounts_receivable) as { due_date: string } | null | undefined
  const pay = pays.map((p) => p.payment_methods?.name).filter(Boolean).join(' + ')
  const nItems = items.reduce((s2, i) => s2 + Number(i.quantity), 0)
  const body = `
    ${opts.copy ? '<div class="c b">*** REIMPRESIÓN ***</div>' : ''}
    ${sale.status === 'anulada' ? '<div class="c b">*** ANULADA ***</div>' : ''}
    ${opts.offline ? '<div class="c b">*** VENTA SIN CONEXIÓN ***</div><div class="c">NÚMERO PROVISIONAL</div>' : ''}
    <div>${sale.doc_type === 'factura' ? 'FACTURA' : 'TICKET'} # ${esc(sale.number)}</div>
    <div>CAJA # ${esc(sale.registers?.code)}</div>
    <div>CAJERO: ${esc(cashier?.full_name || displayLogin(cashier?.email))}</div>
    <div>FECHA: ${esc(formatDateTime(sale.created_at, tz))}</div>
    <div>F. PAGO: ${esc(pay)}</div>
    <div>CLIENTE: ${esc(sale.customer_name)}</div>
    ${sale.customer_tax_id ? `<div>RUC/CÉD.: ${esc(sale.customer_tax_id)}</div>` : ''}
    ${itemsHtml(items, money)}
    <table>
      ${Number(sale.discount_total) > 0 ? `<tr><td>DESCUENTO</td><td class="r">-${formatMoney(sale.discount_total, money)}</td></tr>` : ''}
      <tr><td>SUBTOTAL</td><td class="r">${formatMoney(sale.subtotal, money)}</td></tr>
      <tr><td>IVA</td><td class="r">${formatMoney(sale.tax_total, money)}</td></tr>
      <tr class="grand"><td>TOTAL.........</td><td class="r">${formatMoney(sale.total, money)}</td></tr>
      ${pays.map((p) => p.currency === 'USD'
        ? `<tr><td>${esc(p.payment_methods?.name)} ${formatMoney(p.foreign_amount, USD_FMT)}</td><td class="r">${formatMoney(p.amount, money)}</td></tr><tr><td colspan="2">  T/C ${formatMoney(p.exchange_rate, money)} por US$1</td></tr>`
        : `<tr><td>${esc(p.payment_methods?.name)}${p.reference ? ` (${esc(p.reference)})` : ''}</td><td class="r">${formatMoney(p.amount, money)}</td></tr>`).join('')}
      <tr><td>CAMBIO</td><td class="r">${formatMoney(sale.change_amount, money)}</td></tr>
    </table>
    ${credit && ar?.due_date ? `<div class="b">VENCE EL CRÉDITO: ${esc(formatDate(ar.due_date))}</div>` : ''}
    <br><div>ARTÍCULOS VENDIDOS: ${qty(nItems)}</div><br>
    ${STARS}${STARS}
    ${h.settings.fiscal_notes ? `<div class="c pre">${esc(h.settings.fiscal_notes)}</div>` : ''}
    <div class="c pre">${esc(h.settings.ticket_footer || 'GRACIAS POR SU COMPRA')}</div>
    ${sale.doc_type === 'factura' || credit ? '<div class="sign">FIRMA DEL CLIENTE</div>' : ''}`
  return frame(h, `${sale.number}`, body)
}

/** Imprime (o reimprime) el ticket/factura de una venta con los datos guardados en el servidor. */
export async function printSale(saleId: string, money: MoneySettings, opts: { copy?: boolean } = {}) {
  const { data: sale, error } = await supabase.from('sales')
    .select('*, sale_items(*), sale_payments(amount, reference, kind, currency, foreign_amount, exchange_rate, payment_methods(name)), registers(code), accounts_receivable(due_date)')
    .eq('id', saleId).single()
  if (error) throw error
  const h = await loadHeader(sale.company_id, sale.branch_id)
  const { data: cashier } = await supabase.from('profiles').select('full_name,email').eq('id', sale.user_id).maybeSingle()
  printHtml(saleTicketHtml(h, sale, cashier, money, opts))

}

export async function printQuotation(quotationId: string, money: MoneySettings) {
  const { data: q, error } = await supabase.from('quotations').select('*').eq('id', quotationId).single()
  if (error) throw error
  const h = await loadHeader(q.company_id, q.branch_id)
  const tz = String(h.settings.timezone ?? 'America/Managua')
  const body = `
    <div class="c b">COTIZACIÓN ${esc(q.number)}</div>
    <div>Fecha: ${esc(formatDateTime(q.created_at, tz))}</div>
    <div>Válida hasta: ${esc(q.valid_until)}</div>
    <div>Cliente: ${esc(q.customer_name)}</div>
    ${itemsHtml(q.items as Item[], money)}
    <table class="tot">
      <tr><td>Subtotal</td><td class="r">${formatMoney(q.subtotal, money)}</td></tr>
      ${Number(q.discount_total) > 0 ? `<tr><td>Descuento</td><td class="r">-${formatMoney(q.discount_total, money)}</td></tr>` : ''}
      <tr><td>IVA</td><td class="r">${formatMoney(q.tax_total, money)}</td></tr>
      <tr class="grand"><td>TOTAL</td><td class="r">${formatMoney(q.total, money)}</td></tr>
    </table><hr>
    <div class="c">Precios sujetos a cambio y a existencia.</div>`
  printHtml(frame(h, q.number, body))
}

export async function printCashCut(sessionId: string, money: MoneySettings) {
  const { data: s, error } = await supabase.from('cash_sessions').select('*, registers(code,name)').eq('id', sessionId).single()
  if (error) throw error
  const h = await loadHeader(s.company_id, s.branch_id)
  const tz = String(h.settings.timezone ?? 'America/Managua')
  const sum = s.summary ?? (await supabase.rpc('cash_session_summary', { p_session: sessionId })).data
  const { data: u } = await supabase.from('profiles').select('full_name,email').eq('id', s.user_id).maybeSingle()
  const row = (a: string, b: unknown) => `<tr><td>${esc(a)}</td><td class="r">${formatMoney(Number(b ?? 0), money)}</td></tr>`
  const usdRow = (a: string, b: unknown) => `<tr><td>${esc(a)}</td><td class="r">${formatMoney(Number(b ?? 0), USD_FMT)}</td></tr>`
  const hasUsd = Number(sum.opening_usd ?? 0) !== 0 || Number(sum.expected_usd ?? 0) !== 0 || Number(sum.usd_sales ?? 0) !== 0 || (s.counted_usd != null && Number(s.counted_usd) !== 0)
  const body = `
    <div class="c b">CORTE DE CAJA · TURNO ${s.number}</div>
    <div>Caja: ${esc(s.registers?.code)} · ${esc(u?.full_name || displayLogin(u?.email))}</div>
    <div>Apertura: ${esc(formatDateTime(s.opened_at, tz))}</div>
    ${s.closed_at ? `<div>Cierre: ${esc(formatDateTime(s.closed_at, tz))}</div>` : '<div class="b">TURNO ABIERTO (corte parcial)</div>'}
    <hr><table>
      ${row('Fondo inicial', sum.opening_amount)}
      ${hasUsd && sum.change_given != null
        ? row('Ventas cobradas en C$', Number(sum.cash_sales) + Number(sum.change_given)) + row('Cambio entregado', -sum.change_given)
        : row('Ventas en efectivo (neto)', sum.cash_sales)}
      ${row('Entradas de efectivo', sum.entradas)}
      ${row('Salidas de efectivo', -sum.salidas)}
      ${row('Devoluciones', -sum.devoluciones)}
      ${Number(sum.abonos_cash ?? 0) > 0 ? row('Abonos de clientes (efectivo)', sum.abonos_cash) : ''}
      ${Number(sum.apartados_cash ?? 0) > 0 ? row('Apartados (efectivo)', sum.apartados_cash) : ''}
      ${Number(sum.ingresos_caja ?? 0) > 0 ? row('Ingresos generales', sum.ingresos_caja) : ''}
      ${Number(sum.gastos_caja ?? 0) > 0 ? row('Gastos pagados de caja', -sum.gastos_caja) : ''}
      ${Number(sum.pagos_proveedores ?? 0) > 0 ? row('Pagos a proveedores', -sum.pagos_proveedores) : ''}
      <tr class="grand"><td>${hasUsd ? 'Córdobas esperados' : 'Efectivo esperado'}</td><td class="r">${formatMoney(sum.expected_cash, money)}</td></tr>
      ${s.counted_cash != null ? row(hasUsd ? 'Córdobas contados' : 'Efectivo contado', s.counted_cash) + row('Diferencia', s.difference) : ''}
    </table><hr>
    ${hasUsd ? `<div class="b">Dólares (US$)</div><table>
      ${usdRow('Fondo inicial', sum.opening_usd)}
      ${usdRow('Ventas en dólares', sum.usd_sales)}
      ${Number(sum.usd_entradas ?? 0) > 0 ? usdRow('Entradas', sum.usd_entradas) : ''}
      ${Number(sum.usd_salidas ?? 0) > 0 ? usdRow('Salidas', -sum.usd_salidas) : ''}
      <tr class="grand"><td>Dólares esperados</td><td class="r">${formatMoney(sum.expected_usd, USD_FMT)}</td></tr>
      ${s.counted_usd != null ? usdRow('Dólares contados', s.counted_usd) + usdRow('Diferencia', s.difference_usd) : ''}
    </table><hr>` : ''}
    <div class="b">Ventas por forma de pago</div><table>
      ${(sum.methods as Array<{ name: string; amount: number }>).map((m) => row(m.name, m.amount)).join('')}
    </table><hr><table>
      <tr><td>Ventas</td><td class="r">${sum.sales_count}</td></tr>
      ${row('Total vendido', sum.sales_total)}
      <tr><td>Anuladas</td><td class="r">${sum.voided_count}</td></tr>
      <tr><td>Devoluciones</td><td class="r">${sum.returns_count}</td></tr>
    </table>
    ${s.notes ? `<hr><div class="pre">${esc(s.notes)}</div>` : ''}
    <br><br><div class="c">_______________________<br>Firma</div>`
  printHtml(frame(h, `Corte ${s.number}`, body))
}

/** Recibo de abono de un cliente. */
export async function printCustomerPayment(paymentId: string, money: MoneySettings, opts: { copy?: boolean } = {}) {
  const { data: p, error } = await supabase.from('customer_payments')
    .select('*, customers(name, tax_id), payment_methods(name), payment_allocations(amount, accounts_receivable(number, balance))')
    .eq('id', paymentId).single()
  if (error) throw error
  const h = await loadHeader(p.company_id, p.branch_id)
  const tz = String(h.settings.timezone ?? 'America/Managua')
  const { data: u } = await supabase.from('profiles').select('full_name,email').eq('id', p.user_id).maybeSingle()
  const { data: credit } = await supabase.rpc('customer_credit', { p_customer: p.customer_id })
  const allocs = (p.payment_allocations ?? []) as Array<{ amount: number; accounts_receivable: { number: string } | null }>
  const body = `
    ${opts.copy ? '<div class="c b">*** REIMPRESIÓN ***</div>' : ''}
    ${p.status === 'anulado' ? '<div class="c b">*** ANULADO ***</div>' : ''}
    <div class="c b">RECIBO DE ABONO # ${esc(p.number)}</div>
    <div>FECHA: ${esc(formatDateTime(p.created_at, tz))}</div>
    <div>RECIBIÓ: ${esc(u?.full_name || displayLogin(u?.email))}</div>
    <div>CLIENTE: ${esc(p.customers?.name)}</div>
    ${p.customers?.tax_id ? `<div>RUC/CÉD.: ${esc(p.customers.tax_id)}</div>` : ''}
    <div>F. PAGO: ${esc(p.payment_methods?.name)}${p.reference ? ` (${esc(p.reference)})` : ''}</div>
    <hr><div class="b">APLICADO A</div><table>
      ${allocs.map((a) => `<tr><td>${esc(a.accounts_receivable?.number)}</td><td class="r">${formatMoney(a.amount, money)}</td></tr>`).join('')}
      <tr class="grand"><td>ABONO.........</td><td class="r">${formatMoney(p.amount, money)}</td></tr>
      ${credit ? `<tr><td>SALDO ACTUAL</td><td class="r">${formatMoney(credit.balance, money)}</td></tr>` : ''}
    </table>
    ${p.notes ? `<div class="pre">${esc(p.notes)}</div>` : ''}
    <br>${STARS}
    <div class="c pre">${esc(h.settings.ticket_footer || 'GRACIAS POR SU PAGO')}</div>
    <div class="sign">FIRMA DE QUIEN RECIBE</div>`
  printHtml(frame(h, p.number, body))
}

/** Ticket de apartado: artículos reservados, pagos recibidos y saldo. */
export async function printLayaway(layawayId: string, money: MoneySettings, opts: { copy?: boolean } = {}) {
  const { data: l, error } = await supabase.from('layaways')
    .select('*, layaway_items(*), layaway_payments(number, amount, reference, created_at, payment_methods(name)), customers(tax_id, phone)')
    .eq('id', layawayId).single()
  if (error) throw error
  const h = await loadHeader(l.company_id, l.branch_id)
  const tz = String(h.settings.timezone ?? 'America/Managua')
  const { data: u } = await supabase.from('profiles').select('full_name,email').eq('id', l.user_id).maybeSingle()
  const items = [...(l.layaway_items as Array<Item & { line_no: number }>)].sort((a, b) => a.line_no - b.line_no)
  const pays = [...(l.layaway_payments as Array<{ number: string; amount: number; reference: string | null; created_at: string; payment_methods: { name: string } | null }>)]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
  const paid = pays.reduce((s2, p) => s2 + Number(p.amount), 0)
  const body = `
    ${opts.copy ? '<div class="c b">*** REIMPRESIÓN ***</div>' : ''}
    ${l.status === 'cancelado' ? '<div class="c b">*** CANCELADO ***</div>' : ''}
    ${l.status === 'liquidado' ? '<div class="c b">*** LIQUIDADO ***</div>' : ''}
    <div class="c b">APARTADO # ${esc(l.number)}</div>
    <div>FECHA: ${esc(formatDateTime(l.created_at, tz))}</div>
    <div>ATENDIÓ: ${esc(u?.full_name || displayLogin(u?.email))}</div>
    <div>CLIENTE: ${esc(l.customer_name)}</div>
    ${l.customers?.phone ? `<div>TEL.: ${esc(l.customers.phone)}</div>` : ''}
    ${itemsHtml(items, money)}
    <table>
      <tr class="grand"><td>TOTAL.........</td><td class="r">${formatMoney(l.total, money)}</td></tr>
    </table><hr><div class="b">PAGOS</div><table>
      ${pays.map((p) => `<tr><td>${esc(formatDate(p.created_at))} ${esc(p.payment_methods?.name)}</td><td class="r">${formatMoney(p.amount, money)}</td></tr>`).join('')}
      <tr><td>PAGADO</td><td class="r">${formatMoney(paid, money)}</td></tr>
      <tr class="grand"><td>SALDO</td><td class="r">${formatMoney(Math.max(0, Number(l.total) - paid), money)}</td></tr>
    </table>
    ${l.status === 'vigente' ? `<div class="b">LIQUIDAR A MÁS TARDAR: ${esc(formatDate(l.due_date))}</div>` : ''}
    ${l.status === 'cancelado' && Number(l.refund_amount) > 0 ? `<div>REEMBOLSADO: ${formatMoney(l.refund_amount, money)}</div>` : ''}
    ${l.notes ? `<div class="pre">${esc(l.notes)}</div>` : ''}
    <br>${STARS}
    <div class="c">CONSERVE ESTE COMPROBANTE PARA RETIRAR SU MERCANCÍA</div>
    <div class="sign">FIRMA DEL CLIENTE</div>`
  printHtml(frame(h, l.number, body))
}

/** Corte provisional de las ventas hechas sin conexión en esta computadora. */
export function printProvisionalCut(h: Header, d: {
  session: number; register: string; cashier: string; openedAt: string; now: string
  count: number; total: number; cashNio: number; usd: number; methods: Array<{ name: string; amount: number; usd: number }>
  pending: number; expectedBefore: number | null
}, money: MoneySettings) {
  const tz = String(h.settings.timezone ?? 'America/Managua')
  const row = (a: string, b: number) => `<tr><td>${esc(a)}</td><td class="r">${formatMoney(b, money)}</td></tr>`
  const body = `
    <div class="c b">CORTE PROVISIONAL · SIN CONEXIÓN</div>
    <div>CAJA: ${esc(d.register)} · TURNO ${d.session}</div>
    <div>CAJERO: ${esc(d.cashier)}</div>
    <div>APERTURA: ${esc(formatDateTime(d.openedAt, tz))}</div>
    <div>IMPRESO: ${esc(formatDateTime(d.now, tz))}</div>
    <hr><div class="b">VENTAS SIN CONEXIÓN EN ESTA COMPUTADORA</div><table>
      <tr><td>VENTAS</td><td class="r">${d.count}</td></tr>
      ${d.methods.map((m) => row(m.name + (m.usd ? ` (US$ ${m.usd.toFixed(2)})` : ''), m.amount)).join('')}
      <tr class="grand"><td>TOTAL</td><td class="r">${formatMoney(d.total, money)}</td></tr>
    </table><hr><table>
      ${d.expectedBefore != null ? row('EFECTIVO C$ AL PERDER LA CONEXIÓN', d.expectedBefore) : ''}
      ${row('EFECTIVO C$ SIN CONEXIÓN (NETO DE CAMBIO)', d.cashNio)}
      ${d.expectedBefore != null ? `<tr class="grand"><td>EFECTIVO C$ ESPERADO</td><td class="r">${formatMoney(d.expectedBefore + d.cashNio, money)}</td></tr>` : ''}
      ${d.usd ? `<tr><td>DÓLARES RECIBIDOS SIN CONEXIÓN</td><td class="r">US$ ${d.usd.toFixed(2)}</td></tr>` : ''}
    </table><hr>
    <div>PENDIENTES DE ENVIAR: ${d.pending}</div>
    <div class="pre">Este corte es provisional. El corte oficial se hace cuando vuelva el internet y se envíen las ventas.</div>
    <br><br><div class="c">_______________________<br>Firma</div>`
  printHtml(frame(h, 'Corte provisional', body))
}

import { supabase } from '@/lib/supabase'
import { formatDateTime, formatMoney, type MoneySettings } from '@/lib/money'

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const qty = (n: number) => (Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(3).replace(/0+$/, ''))

type Header = { company: Record<string, string | null>; branch: Record<string, string | null>; settings: Record<string, unknown> }

async function loadHeader(companyId: string, branchId: string): Promise<Header> {
  const [c, b, s] = await Promise.all([
    supabase.from('companies').select('name,legal_name,tax_id,address,phone').eq('id', companyId).single(),
    supabase.from('branches').select('name,address,phone').eq('id', branchId).single(),
    supabase.from('company_settings').select('ticket_header,ticket_footer,ticket_width_mm,fiscal_notes,timezone').eq('company_id', companyId).single(),
  ])
  for (const r of [c, b, s]) if (r.error) throw r.error
  return { company: c.data ?? {}, branch: b.data ?? {}, settings: s.data ?? {} }
}

function frame(h: Header, title: string, body: string) {
  const w = Number(h.settings.ticket_width_mm) === 58 ? 58 : 80
  const head = [
    `<div class="c b big">${esc(h.company.name)}</div>`,
    h.company.legal_name ? `<div class="c">${esc(h.company.legal_name)}</div>` : '',
    h.company.tax_id ? `<div class="c">RUC: ${esc(h.company.tax_id)}</div>` : '',
    `<div class="c">${esc(h.branch.name)}</div>`,
    h.branch.address || h.company.address ? `<div class="c">${esc(h.branch.address || h.company.address)}</div>` : '',
    h.branch.phone || h.company.phone ? `<div class="c">Tel. ${esc(h.branch.phone || h.company.phone)}</div>` : '',
    h.settings.ticket_header ? `<div class="c pre">${esc(h.settings.ticket_header)}</div>` : '',
  ].join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: ${w}mm auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body { margin: 0; width: ${w - 4}mm; font: ${w === 58 ? 10 : 11}px/1.3 "Courier New", monospace; color: #000; }
    .c { text-align: center; } .r { text-align: right; } .b { font-weight: bold; } .big { font-size: 1.3em; } .pre { white-space: pre-wrap; }
    hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
    table { width: 100%; border-collapse: collapse; } td { vertical-align: top; padding: 0; }
    .tot td { padding-top: 1px; } .grand td { font-size: 1.25em; font-weight: bold; }
  </style></head><body>${head}<hr>${body}</body></html>`
}

function printHtml(html: string) {
  const f = document.createElement('iframe')
  f.setAttribute('aria-hidden', 'true')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(f)
  const doc = f.contentDocument!
  doc.open(); doc.write(html); doc.close()
  setTimeout(() => {
    f.contentWindow!.focus()
    f.contentWindow!.print()
    setTimeout(() => f.remove(), 2000)
  }, 150)
}

type Item = { code: string; description: string; quantity: number; unit_price: number; discount_amount: number; line_total: number; unit_code: string }

function itemsHtml(items: Item[], money: MoneySettings) {
  return `<table>${items.map((i) => `
    <tr><td colspan="2">${esc(i.description)}</td></tr>
    <tr><td>${qty(i.quantity)} ${esc(i.unit_code)} x ${formatMoney(i.unit_price, money)}${Number(i.discount_amount) > 0 ? ` <br>desc. -${formatMoney(i.discount_amount, money)}` : ''}</td>
        <td class="r">${formatMoney(i.line_total, money)}</td></tr>`).join('')}</table>`
}

/** Imprime (o reimprime) el ticket/factura de una venta con los datos guardados en el servidor. */
export async function printSale(saleId: string, money: MoneySettings, opts: { copy?: boolean } = {}) {
  const { data: sale, error } = await supabase.from('sales')
    .select('*, sale_items(*), sale_payments(amount, reference, kind, payment_methods(name)), registers(code)')
    .eq('id', saleId).single()
  if (error) throw error
  const h = await loadHeader(sale.company_id, sale.branch_id)
  const { data: cashier } = await supabase.from('profiles').select('full_name,email').eq('id', sale.user_id).maybeSingle()
  const tz = String(h.settings.timezone ?? 'America/Managua')
  const items = [...(sale.sale_items as Item[] & { line_no: number }[])].sort((a, b) => a.line_no - b.line_no)
  const pays = sale.sale_payments as Array<{ amount: number; reference: string | null; payment_methods: { name: string } | null }>
  const body = `
    <div class="c b">${sale.doc_type === 'factura' ? 'FACTURA' : 'TICKET'} ${esc(sale.number)}</div>
    ${opts.copy ? '<div class="c b">*** REIMPRESIÓN ***</div>' : ''}
    ${sale.status === 'anulada' ? '<div class="c b">*** ANULADA ***</div>' : ''}
    <div>Fecha: ${esc(formatDateTime(sale.created_at, tz))}</div>
    <div>Caja: ${esc(sale.registers?.code)} · Cajero: ${esc(cashier?.full_name || cashier?.email || '')}</div>
    <div>Cliente: ${esc(sale.customer_name)}${sale.customer_tax_id ? `<br>RUC/Céd.: ${esc(sale.customer_tax_id)}` : ''}</div>
    <hr>${itemsHtml(items, money)}<hr>
    <table class="tot">
      <tr><td>Subtotal</td><td class="r">${formatMoney(sale.subtotal, money)}</td></tr>
      ${Number(sale.discount_total) > 0 ? `<tr><td>Descuento</td><td class="r">-${formatMoney(sale.discount_total, money)}</td></tr>` : ''}
      <tr><td>IVA</td><td class="r">${formatMoney(sale.tax_total, money)}</td></tr>
      <tr class="grand"><td>TOTAL</td><td class="r">${formatMoney(sale.total, money)}</td></tr>
      ${pays.map((p) => `<tr><td>${esc(p.payment_methods?.name)}${p.reference ? ` (${esc(p.reference)})` : ''}</td><td class="r">${formatMoney(p.amount, money)}</td></tr>`).join('')}
      <tr><td>Cambio</td><td class="r">${formatMoney(sale.change_amount, money)}</td></tr>
    </table>
    <div>Artículos: ${qty(items.reduce((s, i) => s + Number(i.quantity), 0))}</div>
    <hr>
    ${h.settings.fiscal_notes ? `<div class="c pre">${esc(h.settings.fiscal_notes)}</div>` : ''}
    ${h.settings.ticket_footer ? `<div class="c pre">${esc(h.settings.ticket_footer)}</div>` : ''}`
  printHtml(frame(h, `${sale.number}`, body))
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
    <hr>${itemsHtml(q.items as Item[], money)}<hr>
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
  const body = `
    <div class="c b">CORTE DE CAJA · TURNO ${s.number}</div>
    <div>Caja: ${esc(s.registers?.code)} · ${esc(u?.full_name || u?.email || '')}</div>
    <div>Apertura: ${esc(formatDateTime(s.opened_at, tz))}</div>
    ${s.closed_at ? `<div>Cierre: ${esc(formatDateTime(s.closed_at, tz))}</div>` : '<div class="b">TURNO ABIERTO (corte parcial)</div>'}
    <hr><table>
      ${row('Fondo inicial', sum.opening_amount)}
      ${row('Ventas en efectivo (neto)', sum.cash_sales)}
      ${row('Entradas de efectivo', sum.entradas)}
      ${row('Salidas de efectivo', -sum.salidas)}
      ${row('Devoluciones', -sum.devoluciones)}
      <tr class="grand"><td>Efectivo esperado</td><td class="r">${formatMoney(sum.expected_cash, money)}</td></tr>
      ${s.counted_cash != null ? row('Efectivo contado', s.counted_cash) + row('Diferencia', s.difference) : ''}
    </table><hr>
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

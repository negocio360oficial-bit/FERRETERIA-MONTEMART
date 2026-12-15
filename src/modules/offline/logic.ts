// Ventas sin conexión: reglas puras (sin navegador) para poder probarlas.
// El servidor vuelve a validar todo al recibir cada venta (public.sync_offline_sale).
import { addMoney, roundMoney } from '@/lib/money'
import { applyPromos, cartTotals, usdToNio, type ActivePromo, type CartLine } from '@/modules/pos/api'

/** Días que una computadora puede vender sin conexión con la misma copia (decisión del cliente). */
export const MAX_OFFLINE_DAYS = 7

export type SnapProduct = {
  id: string; code: string; name: string; unit_code: string; allow_decimals: boolean; price: number | null
  tax_rate: number; is_kit: boolean; is_service: boolean; stock: number | null
  kit: Array<{ id: string; qty: number }> | null; barcodes: string[] | null
}
export type SnapMethod = { id: string; name: string; kind: string; currency: string; requires_reference: boolean }

/** Copia de trabajo descargada mientras había internet (public.offline_snapshot + datos del turno). */
export type Snapshot = {
  version: 1
  active: boolean
  taken_at: string
  company_id: string
  company_name: string
  branch_id: string
  branch_name: string
  user_id: string
  user_label: string
  session: { id: string; number: number; register_id: string; register_code: string; opened_at: string }
  /** Resumen del turno al tomar la copia (para el corte provisional). */
  summary: { expected_cash: number; sales_total: number; sales_count: number } | null
  customer: { id: string; name: string; list: number }
  settings: { prices_include_tax: boolean; tax_mode: 'siempre' | 'opcional' | 'nunca'; tax_default_on: boolean; usd_enabled: boolean; usd_rate: number | null; allow_negative_stock: boolean }
  methods: SnapMethod[]
  products: SnapProduct[]
  promos: ActivePromo[]
  offline_seq: Record<string, number>
  /** Datos del encabezado del ticket. */
  header: { company: Record<string, string | null>; branch: Record<string, string | null>; settings: Record<string, unknown> }
}

export type OfflineLine = { product_id: string; code: string; name: string; unit_code: string; quantity: number; unit_price: number; list_price: number; tax_rate: number; promo?: string | null }
export type OfflinePayment = { method_id: string; name: string; kind: string; currency: string; amount: number; foreign_amount?: number | null; reference?: string | null }

/** Venta hecha sin conexión, tal como se guarda en la computadora y se envía al servidor. */
export type OfflineSale = {
  offline_id: string
  offline_number: string
  company_id: string
  branch_id: string
  session_id: string
  register_code: string
  user_id: string
  user_label: string
  sold_at: string
  apply_tax: boolean
  usd_rate: number | null
  lines: OfflineLine[]
  payments: OfflinePayment[]
  totals: { subtotal: number; tax: number; total: number; paid: number; change: number; items: number }
  /** pendiente: aún no llega al servidor. enviada: el servidor la tiene (registrada o con problema). error: el servidor la rechazó. */
  status: 'pendiente' | 'enviada' | 'error'
  server?: { status?: string; number?: string | null; error?: string | null; warnings?: unknown[] }
  sent_at?: string
}

/** La copia sirve para vender: activa, con turno y no más vieja de 7 días. */
export function snapshotUsable(s: Snapshot | null | undefined, now = new Date()): s is Snapshot {
  if (!s || !s.active) return false
  return now.getTime() - new Date(s.taken_at).getTime() <= MAX_OFFLINE_DAYS * 86_400_000
}

export function daysLeft(s: Snapshot, now = new Date()) {
  return Math.max(0, MAX_OFFLINE_DAYS - Math.floor((now.getTime() - new Date(s.taken_at).getTime()) / 86_400_000))
}

/** Código de caja seguro para el número provisional (letras, números, _ y -). */
export const registerTag = (code: string) => code.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'CAJA'

/** Siguiente número provisional: nunca repite uno usado en esta computadora ni uno que ya tenga el servidor. */
export function nextOfflineNumber(registerCode: string, localSeq: number, serverSeq: number) {
  const seq = Math.max(localSeq, serverSeq) + 1
  return { seq, number: `SC-${registerTag(registerCode)}-${String(seq).padStart(4, '0')}` }
}

/** «3*MART-16» → cantidad 3 y texto MART-16. */
export function parseQuery(q: string) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*\*\s*(.+)$/.exec(q)
  return m ? { qty: Number(m[1].replace(',', '.')), text: m[2].trim() } : { qty: 1, text: q.trim() }
}

/** Busca en la copia: código o código de barras exacto primero, luego por nombre o inicio de código. */
export function searchProducts(products: SnapProduct[], text: string, limit = 20) {
  const t = text.trim().toLowerCase()
  if (!t) return { exact: null as SnapProduct | null, list: [] as SnapProduct[] }
  const exact = products.find((p) => p.code.toLowerCase() === t || (p.barcodes ?? []).includes(text.trim())) ?? null
  const list = products.filter((p) => p !== exact && (p.name.toLowerCase().includes(t) || p.code.toLowerCase().startsWith(t))).slice(0, limit)
  return { exact, list: exact ? [exact, ...list].slice(0, limit) : list }
}

/**
 * Existencia disponible en esta computadora: la de la copia menos lo que ya se vendió
 * sin conexión desde que se tomó (incluye componentes de kits).
 */
export function localStock(products: SnapProduct[], sales: OfflineSale[], takenAt: string) {
  const byId = new Map(products.map((p) => [p.id, p]))
  const stock = new Map<string, number>()
  for (const p of products) if (!p.is_kit && !p.is_service && p.stock != null) stock.set(p.id, Number(p.stock))
  const take = (id: string, q: number) => { if (stock.has(id)) stock.set(id, roundQty(stock.get(id)! - q)) }
  for (const s of sales) {
    if (s.sold_at < takenAt) continue // ya incluida en la copia
    for (const l of s.lines) consume(byId.get(l.product_id), l.quantity, take)
  }
  return stock
}

function consume(p: SnapProduct | undefined, qty: number, take: (id: string, q: number) => void) {
  if (!p || p.is_service) return
  if (p.is_kit) for (const c of p.kit ?? []) take(c.id, c.qty * qty)
  else take(p.id, qty)
}
const roundQty = (n: number) => Math.round(n * 1000) / 1000

/** Cuánto se puede vender de un producto con lo que queda en esta computadora. */
export function availableFor(p: SnapProduct, stock: Map<string, number>, inCart: OfflineLine[], byId: Map<string, SnapProduct>) {
  if (p.is_service) return Infinity
  const used = new Map<string, number>()
  for (const l of inCart) consume(byId.get(l.product_id), l.quantity, (id, q) => used.set(id, (used.get(id) ?? 0) + q))
  const left = (id: string) => (stock.get(id) ?? 0) - (used.get(id) ?? 0)
  if (p.is_kit) {
    const parts = (p.kit ?? []).map((c) => Math.floor(left(c.id) / c.qty))
    return parts.length ? Math.max(0, Math.min(...parts)) : 0
  }
  return Math.max(0, roundQty(left(p.id)))
}

/** ¿Se cobra IVA? Igual que el servidor: siempre / nunca / opcional (casilla). */
export const taxOn = (mode: Snapshot['settings']['tax_mode'], checkbox: boolean) => (mode === 'siempre' ? true : mode === 'nunca' ? false : checkbox)

/** Precios del carrito con las promociones vigentes de la copia (mismas reglas que el servidor). */
export function priceCart(lines: OfflineLine[], products: Map<string, SnapProduct>, promos: ActivePromo[], today: string) {
  const live = promos.filter((p) => !p.ends_on || p.ends_on >= today)
  const asCart: CartLine[] = lines.map((l) => {
    const p = products.get(l.product_id)
    const base = Number(p?.price ?? l.list_price)
    return { key: l.product_id, product_id: l.product_id, code: l.code, name: l.name, unit_code: l.unit_code, allow_decimals: !!p?.allow_decimals,
      quantity: l.quantity, list_price: base, unit_price: null, discount_pct: 0, tax_rate: Number(p?.tax_rate ?? l.tax_rate), stock: null, image_url: null }
  })
  return applyPromos(asCart, live).map((c, i) => ({ ...lines[i], list_price: c.list_price, unit_price: c.list_price, tax_rate: c.tax_rate, promo: c.promo ?? null }))
}

export function offlineTotals(lines: OfflineLine[], pricesIncludeTax: boolean, applyTax: boolean) {
  return cartTotals(lines.map((l) => ({ key: l.product_id, product_id: l.product_id, code: l.code, name: l.name, unit_code: l.unit_code, allow_decimals: true,
    quantity: l.quantity, list_price: l.unit_price, unit_price: null, discount_pct: 0, tax_rate: l.tax_rate, stock: null, image_url: null })), pricesIncludeTax, applyTax)
}

/** Valida el cobro con las mismas reglas del servidor. Devuelve el error o los montos. */
export function checkPayments(total: number, pays: OfflinePayment[], usdRate: number | null) {
  let paid = 0, cash = 0, noncash = 0
  const out: OfflinePayment[] = []
  for (const p of pays) {
    let amount = roundMoney(p.amount)
    if (p.currency === 'USD') {
      if (!usdRate) return { error: 'No hay tipo de cambio guardado para cobrar en dólares' }
      if (!p.foreign_amount || p.foreign_amount <= 0) continue
      amount = usdToNio(p.foreign_amount, usdRate)
    }
    if (!amount || amount <= 0) continue
    if (p.kind === 'credito' || p.kind === 'anticipo') return { error: 'Sin conexión solo se vende de contado' }
    paid = addMoney([paid, amount])
    if (p.kind === 'efectivo') cash = addMoney([cash, amount]); else noncash = addMoney([noncash, amount])
    out.push({ ...p, amount })
  }
  if (!out.length) return { error: 'Indique cuánto pagó el cliente' }
  if (noncash > total) return { error: 'Los pagos que no son en efectivo no pueden superar el total' }
  if (paid < total) return { error: `Falta por cobrar C$ ${roundMoney(total - paid).toFixed(2)}` }
  const change = roundMoney(paid - total)
  if (change > cash) return { error: 'Solo se puede dar cambio de pagos en efectivo' }
  return { payments: out, paid, change }
}

/** Lo que se envía al servidor (public.sync_offline_sale). */
export const toServer = (s: OfflineSale) => ({
  offline_id: s.offline_id, offline_number: s.offline_number, session_id: s.session_id, sold_at: s.sold_at,
  apply_tax: s.apply_tax, usd_rate: s.usd_rate, total: s.totals.total,
  lines: s.lines.map((l) => ({ product_id: l.product_id, quantity: l.quantity, unit_price: l.unit_price })),
  payments: s.payments.map((p) => ({ method_id: p.method_id, amount: p.amount, reference: p.reference ?? null, foreign_amount: p.foreign_amount ?? null })),
})

/** Resumen del corte provisional de un turno (ventas de esta computadora sin conexión). */
export function provisionalCut(sales: OfflineSale[], sessionId: string) {
  const mine = sales.filter((s) => s.session_id === sessionId)
  const byMethod = new Map<string, { name: string; amount: number; usd: number }>()
  let total = 0, cash = 0, usd = 0
  for (const s of mine) {
    total = addMoney([total, s.totals.total])
    for (const p of s.payments) {
      const m = byMethod.get(p.method_id) ?? { name: p.name, amount: 0, usd: 0 }
      m.amount = addMoney([m.amount, p.amount]); if (p.currency === 'USD') m.usd = addMoney([m.usd, p.foreign_amount ?? 0])
      byMethod.set(p.method_id, m)
      if (p.kind === 'efectivo' && p.currency !== 'USD') cash = addMoney([cash, p.amount])
      if (p.currency === 'USD') usd = addMoney([usd, p.foreign_amount ?? 0])
    }
    cash = roundMoney(cash - s.totals.change)
  }
  return { count: mine.length, total, cashNio: cash, usd, methods: [...byMethod.values()], pending: mine.filter((s) => s.status === 'pendiente').length }
}

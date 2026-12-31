import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { assertRpcOk } from '@/lib/errors'
import { addMoney, roundMoney, type MoneySettings } from '@/lib/money'

export type PaymentMethod = {
  id: string; code: string; name: string; kind: string; requires_reference: boolean; position: number; status: string; currency: 'NIO' | 'USD'
}
/** Formato de los importes en dólares. */
export const USD: MoneySettings = { symbol: 'US$', decimals: 2 }
export type Customer = {
  id: string; code: string | null; name: string; legal_name: string | null; tax_id: string | null; phone: string | null; email: string | null
  address: string | null; price_list_position: number; credit_limit: number; credit_days: number; is_default: boolean; notes: string | null; status: string
}
export type CashSession = {
  id: string; company_id: string; branch_id: string; register_id: string; user_id: string; number: number; opening_amount: number
  status: 'abierto' | 'cerrado'; opened_at: string; closed_at: string | null; expected_cash: number | null; counted_cash: number | null
  difference: number | null; summary: SessionSummary | null; notes: string | null
  opening_usd: number; expected_usd: number | null; counted_usd: number | null; difference_usd: number | null
  registers?: { code: string; name: string } | null
}
export type SessionSummary = {
  opening_amount: number; methods: Array<{ method_id: string; name: string; kind: string; amount: number; currency?: string; foreign_amount?: number | null }>
  cash_sales: number; entradas: number; salidas: number; devoluciones: number; expected_cash: number
  sales_count: number; sales_total: number; invoices_count: number; discounts: number; taxes: number; cost_total: number
  voided_count: number; returns_count: number; returns_total: number
  abonos_count?: number; abonos_total?: number; abonos_cash?: number
  pagos_proveedores?: number; apartados_count?: number; apartados_total?: number; apartados_cash?: number
  gastos_caja?: number; ingresos_caja?: number
  change_given?: number; opening_usd?: number; usd_sales?: number; usd_sales_nio?: number; usd_entradas?: number; usd_salidas?: number; expected_usd?: number
}
export type PosProduct = {
  id: string; code: string; name: string; unit_code: string; allow_decimals: boolean; price: number | null; list1_price: number | null
  tax_rate: number; stock: number | null; is_kit: boolean; is_service: boolean; image_url: string | null; exact: boolean
}
/** Renglón del carrito. Los importes mostrados son vista previa: el servidor recalcula todo al cobrar. */
export type CartLine = {
  key: string
  product_id: string | null
  code: string
  name: string
  unit_code: string
  allow_decimals: boolean
  quantity: number
  list_price: number
  unit_price: number | null // null = precio de lista
  discount_pct: number
  tax_rate: number
  stock: number | null
  image_url: string | null
  generic?: { description: string; price: number }
  /** Nombre de la promoción vigente aplicada al precio de lista (solo vista previa). */
  promo?: string | null
}
export type Cart = { lines: CartLine[]; customer: Customer | null; list_position: number; quotation_id?: string | null; suspended_id?: string | null }

export const emptyCart = (): Cart => ({ lines: [], customer: null, list_position: 1 })

export function lineTotal(l: CartLine) {
  // El servidor guarda y cobra el precio unitario con 2 decimales: aquí igual, para que el total
  // de la pantalla sea exactamente el que se cobra (p. ej. 13650/98 = 139.2857… se cobra a 139.29).
  const price = roundMoney(l.generic ? l.generic.price : (l.unit_price ?? l.list_price))
  const gross = roundMoney(price * l.quantity)
  const disc = roundMoney((gross * l.discount_pct) / 100)
  return { price, gross, disc, net: roundMoney(gross - disc) }
}

/** Totales de vista previa con la misma regla del servidor (IVA incluido o agregado). */
export function cartTotals(lines: CartLine[], pricesIncludeTax: boolean, applyTax = true) {
  let sub = 0, tax = 0, disc = 0, total = 0, items = 0
  for (const l of lines) {
    const t = lineTotal(l)
    const r = applyTax ? l.tax_rate / 100 : 0
    const lineTax = pricesIncludeTax ? roundMoney(t.net - t.net / (1 + r)) : roundMoney(t.net * r)
    const lineTotalV = pricesIncludeTax ? t.net : addMoney([t.net, lineTax])
    sub = addMoney([sub, lineTotalV - lineTax]); tax = addMoney([tax, lineTax]); disc = addMoney([disc, t.disc]); total = addMoney([total, lineTotalV])
    items += l.quantity
  }
  return { subtotal: sub, tax, discount: disc, total, items }
}

export const toServerLines = (lines: CartLine[]) =>
  lines.map((l) => l.generic
    ? { generic: { description: l.generic.description, price: l.generic.price, tax_rate: l.tax_rate }, quantity: l.quantity, discount_pct: l.discount_pct }
    : { product_id: l.product_id, quantity: l.quantity, discount_pct: l.discount_pct, ...(l.unit_price != null ? { unit_price: l.unit_price } : {}) })

/**
 * Formas de pago. «Anticipo de apartado» es interna (solo la usa el servidor al liquidar apartados)
 * y los dólares solo se reciben en ventas de caja: el resto de pantallas no los ofrece (el servidor los rechaza).
 */
export const usePaymentMethods = (companyId: string, opts: { withUsd?: boolean } = {}) => useQuery({
  queryKey: ['payment_methods', companyId],
  queryFn: async () => {
    const { data, error } = await supabase.from('payment_methods').select('*').eq('company_id', companyId).order('position').order('code')
    if (error) throw error
    return (data as PaymentMethod[]).filter((m) => m.kind !== 'anticipo')
  },
  select: (rows: PaymentMethod[]) => (opts.withUsd ? rows : rows.filter((m) => m.currency !== 'USD')),
})

export type PosSettings = {
  prices_include_tax: boolean; default_tax_rate: number; tax_mode: 'siempre' | 'opcional' | 'nunca'; tax_default_on: boolean
  usd_enabled: boolean; usd_rate: number | null; usd_rate_updated_at: string | null
  credit_default_days: number; credit_default_limit: number; credit_block_overdue: boolean; credit_grace_days: number
}
/** Reglas de cobro de la empresa (IVA, dólares y crédito). El servidor las vuelve a aplicar al guardar. */
export const usePosSettings = (companyId: string) => useQuery({
  queryKey: ['pos_settings', companyId],
  queryFn: async () => {
    const { data, error } = await supabase.from('company_settings')
      .select('prices_include_tax,default_tax_rate,tax_mode,tax_default_on,usd_enabled,usd_rate,usd_rate_updated_at,credit_default_days,credit_default_limit,credit_block_overdue,credit_grace_days')
      .eq('company_id', companyId).single()
    if (error) throw error
    const d = data as PosSettings
    return { ...d, usd_rate: d.usd_rate == null ? null : Number(d.usd_rate), default_tax_rate: Number(d.default_tax_rate), credit_default_limit: Number(d.credit_default_limit) }
  },
})

/** Dólares habilitados y con tipo de cambio: se puede cobrar en US$. */
export const usdReady = (s: PosSettings | undefined): s is PosSettings & { usd_rate: number } => !!s?.usd_enabled && !!s.usd_rate && s.usd_rate > 0

/** El tipo de cambio no se actualizó en el día de hoy (zona horaria de la empresa). */
export const rateIsStale = (updatedAt: string | null | undefined, timeZone: string, now: Date) => {
  if (!updatedAt) return false
  const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone })
  return day(new Date(updatedAt)) !== day(now)
}

/** Conversión igual a la del servidor: US$ × tipo de cambio, redondeado a centavos de córdoba. */
export const usdToNio = (usd: number, rate: number) => {
  // Aritmética entera exacta (centavos de dólar × diezmilésimas de la tasa) para coincidir con NUMERIC del servidor.
  const p = Math.round(usd * 100) * Math.round(rate * 10000)
  return Math.floor((p + 5000) / 10000) / 100
}
/** Cuántos dólares cubren un monto en córdobas (redondeado hacia arriba al centavo de dólar). */
export const nioToUsdCeil = (nio: number, rate: number) => {
  let usd = Math.ceil(roundMoney(nio / rate) * 100 - 1e-9) / 100
  while (usdToNio(usd, rate) < nio) usd = roundMoney(usd + 0.01)
  return usd
}

export const useDefaultCustomer = (companyId: string) => useQuery({
  queryKey: ['default_customer', companyId],
  queryFn: async () => {
    const { data, error } = await supabase.from('customers').select('*').eq('company_id', companyId).eq('is_default', true).maybeSingle()
    if (error) throw error
    return data as Customer | null
  },
})

export async function searchCustomers(companyId: string, q: string) {
  let req = supabase.from('customers').select('*').eq('company_id', companyId).eq('status', 'activo').order('is_default', { ascending: false }).order('name').limit(30)
  const t = q.trim().replace(/[%,()]/g, ' ')
  if (t) req = req.or(`name.ilike.%${t}%,code.ilike.%${t}%,tax_id.ilike.%${t}%,phone.ilike.%${t}%`)
  const { data, error } = await req
  if (error) throw error
  return data as Customer[]
}

export const useMySession = (companyId: string, userId: string | undefined) => useQuery({
  queryKey: ['my_session', companyId, userId],
  enabled: !!userId,
  queryFn: async () => {
    // El turno abierto del usuario en ESTA computadora (con varias computadoras, cada una usa el de sus cajas).
    const { data, error } = await supabase.rpc('my_cash_session', { p_company: companyId })
    if (error) throw error
    return (data ?? null) as CashSession | null
  },
})

export async function posProducts(companyId: string, branchId: string, q: string, list: number, limit = 30) {
  const { data, error } = await supabase.rpc('pos_products', { p_company: companyId, p_branch: branchId, p_query: q, p_list_position: list, p_limit: limit })
  if (error) throw error
  return (data ?? []) as PosProduct[]
}

export async function sessionSummary(sessionId: string) {
  const { data, error } = await supabase.rpc('cash_session_summary', { p_session: sessionId })
  if (error) throw error
  return data as SessionSummary
}

export async function rpc<T = Record<string, unknown>>(fn: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return assertRpcOk(data) as T & { ok: boolean }
}

export const KIND_LABEL: Record<string, string> = {
  efectivo: 'Efectivo', tarjeta_credito: 'Tarjeta de crédito', tarjeta_debito: 'Tarjeta de débito', transferencia: 'Transferencia',
  cheque: 'Cheque', credito: 'Crédito', otro: 'Otro', anticipo: 'Anticipo de apartado',
}

export type CustomerCredit = {
  credit_limit: number; credit_days: number; balance: number; available: number; overdue: number; open_count: number; oldest_due: string | null
  blocked?: boolean; blocked_amount?: number; grace_days?: number
}
export const useCustomerCredit = (customerId: string | null | undefined, enabled = true) => useQuery({
  queryKey: ['customer_credit', customerId],
  enabled: !!customerId && enabled,
  queryFn: async () => {
    const { data, error } = await supabase.rpc('customer_credit', { p_customer: customerId })
    if (error) throw error
    return data as CustomerCredit
  },
})

/* ------------------------------ Promociones ------------------------------ */
export type ActivePromo = { product_id: string; min_qty: number; promo_price: number; name: string; ends_on: string }

export const useActivePromotions = (companyId: string, productIds: string[], list: number) => useQuery({
  queryKey: ['active_promotions', companyId, list, productIds.join(',')],
  enabled: productIds.length > 0,
  staleTime: 60_000,
  queryFn: async () => {
    const { data, error } = await supabase.rpc('active_promotions', { p_company: companyId, p_products: productIds, p_list_position: list })
    if (error) throw error
    return (data ?? []) as ActivePromo[]
  },
})

/** Aplica al precio de lista la mejor promoción vigente para la cantidad (misma regla que el servidor). */
export function applyPromos(lines: CartLine[], promos: ActivePromo[] | undefined): CartLine[] {
  if (!promos?.length) return lines
  return lines.map((l) => {
    if (l.generic || !l.product_id) return l
    let best: ActivePromo | null = null
    for (const p of promos) {
      if (p.product_id === l.product_id && Number(p.min_qty) <= l.quantity && (!best || Number(p.promo_price) < Number(best.promo_price))) best = p
    }
    return best && Number(best.promo_price) < l.list_price ? { ...l, list_price: Number(best.promo_price), promo: best.name } : l
  })
}

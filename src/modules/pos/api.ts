import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { assertRpcOk } from '@/lib/errors'
import { addMoney, roundMoney } from '@/lib/money'

export type PaymentMethod = { id: string; code: string; name: string; kind: string; requires_reference: boolean; position: number; status: string }
export type Customer = {
  id: string; code: string | null; name: string; legal_name: string | null; tax_id: string | null; phone: string | null; email: string | null
  address: string | null; price_list_position: number; credit_limit: number; credit_days: number; is_default: boolean; notes: string | null; status: string
}
export type CashSession = {
  id: string; company_id: string; branch_id: string; register_id: string; user_id: string; number: number; opening_amount: number
  status: 'abierto' | 'cerrado'; opened_at: string; closed_at: string | null; expected_cash: number | null; counted_cash: number | null
  difference: number | null; summary: SessionSummary | null; notes: string | null
  registers?: { code: string; name: string } | null
}
export type SessionSummary = {
  opening_amount: number; methods: Array<{ method_id: string; name: string; kind: string; amount: number }>
  cash_sales: number; entradas: number; salidas: number; devoluciones: number; expected_cash: number
  sales_count: number; sales_total: number; invoices_count: number; discounts: number; taxes: number; cost_total: number
  voided_count: number; returns_count: number; returns_total: number
  abonos_count?: number; abonos_total?: number; abonos_cash?: number
  pagos_proveedores?: number; apartados_count?: number; apartados_total?: number; apartados_cash?: number
  gastos_caja?: number; ingresos_caja?: number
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
  const price = l.generic ? l.generic.price : (l.unit_price ?? l.list_price)
  const gross = roundMoney(price * l.quantity)
  const disc = roundMoney((gross * l.discount_pct) / 100)
  return { price, gross, disc, net: roundMoney(gross - disc) }
}

/** Totales de vista previa con la misma regla del servidor (IVA incluido o agregado). */
export function cartTotals(lines: CartLine[], pricesIncludeTax: boolean) {
  let sub = 0, tax = 0, disc = 0, total = 0, items = 0
  for (const l of lines) {
    const t = lineTotal(l)
    const r = l.tax_rate / 100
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

export const usePaymentMethods = (companyId: string) => useQuery({
  queryKey: ['payment_methods', companyId],
  queryFn: async () => {
    const { data, error } = await supabase.from('payment_methods').select('*').eq('company_id', companyId).order('position')
    if (error) throw error
    // «Anticipo de apartado» es interna: solo la usa el servidor al liquidar apartados.
    return (data as PaymentMethod[]).filter((m) => m.kind !== 'anticipo')
  },
})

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
    const { data, error } = await supabase.from('cash_sessions').select('*, registers(code,name)')
      .eq('company_id', companyId).eq('user_id', userId!).eq('status', 'abierto').maybeSingle()
    if (error) throw error
    return data as CashSession | null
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

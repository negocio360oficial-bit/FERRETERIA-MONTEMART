import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

export type PurchaseOrder = {
  id: string; number: string; branch_id: string; warehouse_id: string; supplier_id: string; status: 'emitida' | 'parcial' | 'recibida' | 'cancelada'
  expected_date: string | null; notes: string | null; total: number; created_at: string; cancel_reason: string | null
  suppliers?: { trade_name: string } | null
  purchase_order_items?: Array<{ id: string; line_no: number; product_id: string; quantity: number; unit_cost: number; received_qty: number
    products?: { code: string; name: string; tracks_lots: boolean; product_units?: { code: string; allow_decimals: boolean } | null } | null }>
}
export type Purchase = {
  id: string; number: string; branch_id: string; supplier_id: string; order_id: string | null; supplier_invoice: string | null; invoice_date: string
  payment_type: 'contado' | 'credito'; subtotal: number; discount: number; tax_total: number; total: number; notes: string | null
  status: 'aplicada' | 'anulada'; created_at: string; void_reason: string | null
  suppliers?: { trade_name: string } | null
  warehouses?: { name: string } | null
  purchase_orders?: { number: string } | null
  accounts_payable?: { balance: number; due_date: string; status: string } | Array<{ balance: number; due_date: string; status: string }> | null
  purchase_items?: Array<{ line_no: number; quantity: number; unit_cost: number; line_total: number; lot_number: string | null; exp_date: string | null; products?: { code: string; name: string } | null }>
}
export type Payable = {
  id: string; number: string; purchase_id: string; amount: number; balance: number; due_date: string; status: 'pendiente' | 'pagada' | 'anulada'; created_at: string
  purchases?: { number: string; supplier_invoice: string | null; invoice_date: string } | null
}
export type SupplierPayment = {
  id: string; number: string; supplier_id: string; amount: number; kind: string; reference: string | null; notes: string | null
  status: 'aplicado' | 'anulado'; created_at: string; session_id: string | null; void_reason: string | null
  payment_methods?: { name: string } | null; suppliers?: { trade_name: string } | null
  supplier_payment_allocations?: Array<{ amount: number; accounts_payable?: { number: string } | null }>
}
export type PayablesRow = {
  id: string; code: string | null; name: string; phone: string | null; payment_terms_days: number; balance: number; overdue: number; due_7: number
  open_count: number; oldest_due: string | null
}

export const PO_STATUS: Record<string, { label: string; tone: 'blue' | 'amber' | 'green' | 'slate' }> = {
  emitida: { label: 'Emitida', tone: 'blue' }, parcial: { label: 'Recibida parcial', tone: 'amber' },
  recibida: { label: 'Recibida', tone: 'green' }, cancelada: { label: 'Cancelada', tone: 'slate' },
}

export const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null)

export const usePurchaseOrders = (companyId: string, status: string) => useQuery({
  queryKey: ['purchase_orders', companyId, status],
  queryFn: async () => {
    let q = supabase.from('purchase_orders').select('*, suppliers(trade_name)').eq('company_id', companyId).order('created_at', { ascending: false }).limit(300)
    if (status === 'pendientes') q = q.in('status', ['emitida', 'parcial'])
    else if (status) q = q.eq('status', status)
    const { data, error } = await q
    if (error) throw error
    return data as PurchaseOrder[]
  },
})

export async function loadPurchaseOrder(id: string) {
  const { data, error } = await supabase.from('purchase_orders')
    .select('*, suppliers(trade_name), purchase_order_items(*, products(code, name, tracks_lots, product_units(code, allow_decimals)))').eq('id', id).single()
  if (error) throw error
  return data as PurchaseOrder
}

export const usePurchases = (companyId: string, opts: { status: string; supplier?: string; from?: string; to?: string }) => useQuery({
  queryKey: ['purchases', companyId, opts],
  queryFn: async () => {
    let q = supabase.from('purchases').select('*, suppliers(trade_name), accounts_payable(balance, due_date, status)')
      .eq('company_id', companyId).order('created_at', { ascending: false }).limit(300)
    if (opts.status) q = q.eq('status', opts.status)
    if (opts.supplier) q = q.eq('supplier_id', opts.supplier)
    if (opts.from) q = q.gte('invoice_date', opts.from)
    if (opts.to) q = q.lte('invoice_date', opts.to)
    const { data, error } = await q
    if (error) throw error
    return data as Purchase[]
  },
})

export const usePayablesOverview = (companyId: string, onlyOverdue: boolean) => useQuery({
  queryKey: ['payables', companyId, onlyOverdue],
  queryFn: async () => {
    const { data, error } = await supabase.rpc('payables_overview', { p_company: companyId, p_only_overdue: onlyOverdue })
    if (error) throw error
    return (data ?? []) as PayablesRow[]
  },
})

export const useSupplierPayables = (supplierId: string, all: boolean) => useQuery({
  queryKey: ['supplier_payables', supplierId, all],
  queryFn: async () => {
    let q = supabase.from('accounts_payable').select('*, purchases(number, supplier_invoice, invoice_date)').eq('supplier_id', supplierId).order('due_date').order('created_at')
    q = all ? q.neq('status', 'anulada') : q.eq('status', 'pendiente')
    const { data, error } = await q.limit(500)
    if (error) throw error
    return data as Payable[]
  },
})

export const useSupplierPayments = (companyId: string, supplierId?: string) => useQuery({
  queryKey: ['supplier_payments', companyId, supplierId ?? ''],
  queryFn: async () => {
    let q = supabase.from('supplier_payments').select('*, payment_methods(name), suppliers(trade_name), supplier_payment_allocations(amount, accounts_payable(number))')
      .eq('company_id', companyId).order('created_at', { ascending: false }).limit(300)
    if (supplierId) q = q.eq('supplier_id', supplierId)
    const { data, error } = await q
    if (error) throw error
    return data as SupplierPayment[]
  },
})

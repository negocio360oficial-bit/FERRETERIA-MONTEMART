import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Customer } from '@/modules/pos/api'
import { supabase } from '@/lib/supabase'

export type CarteraRow = {
  id: string; code: string | null; name: string; phone: string | null; credit_limit: number; credit_days: number
  balance: number; overdue: number; current: number; d1_30: number; d31_60: number; d61_90: number; d90: number
  open_count: number; oldest_due: string | null; last_payment: string | null
}
export type Receivable = {
  id: string; number: string; sale_id: string; branch_id: string; amount: number; balance: number; due_date: string
  status: 'pendiente' | 'pagada' | 'anulada'; created_at: string; paid_at: string | null
}
export type CustomerPayment = {
  id: string; number: string; customer_id: string; amount: number; kind: string; reference: string | null; notes: string | null
  status: 'aplicado' | 'anulado'; created_at: string; session_id: string | null; void_reason: string | null
  payment_methods?: { name: string } | null
  customers?: { name: string } | null
  payment_allocations?: Array<{ amount: number; receivable_id: string; accounts_receivable?: { number: string } | null }>
}

export const useCartera = (companyId: string, onlyOverdue: boolean) => useQuery({
  queryKey: ['cartera', companyId, onlyOverdue],
  queryFn: async () => {
    const { data, error } = await supabase.rpc('receivables_overview', { p_company: companyId, p_only_overdue: onlyOverdue })
    if (error) throw error
    return (data ?? []) as CarteraRow[]
  },
})

export const useReceivables = (customerId: string, all: boolean) => useQuery({
  queryKey: ['receivables', customerId, all],
  queryFn: async () => {
    let q = supabase.from('accounts_receivable').select('*').eq('customer_id', customerId).order('due_date').order('created_at')
    if (!all) q = q.eq('status', 'pendiente')
    const { data, error } = await q.limit(500)
    if (error) throw error
    return data as Receivable[]
  },
})

/** Días de atraso respecto de hoy (fecha local); negativo = faltan días. */
export function daysLate(due: string, today = new Date()) {
  const [y, m, d] = due.slice(0, 10).split('-').map(Number)
  const dueUtc = Date.UTC(y, m - 1, d)
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((todayUtc - dueUtc) / 86_400_000)
}

export const useCustomer = (id: string) => useQuery({
  queryKey: ['customer', id],
  queryFn: async () => {
    const { data, error } = await supabase.from('customers').select('*').eq('id', id).single()
    if (error) throw error
    return data as Customer
  },
})

/** Refresca todo lo que cambia con un abono o su anulación. */
export function useRefrescarCuenta(id: string) {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['receivables', id] })
    void qc.invalidateQueries({ queryKey: ['customer_credit', id] })
    void qc.invalidateQueries({ queryKey: ['customer_payments'] })
    void qc.invalidateQueries({ queryKey: ['cartera'] })
  }
}


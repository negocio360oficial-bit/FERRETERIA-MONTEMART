import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

export type Layaway = {
  id: string; number: string; branch_id: string; customer_id: string; customer_name: string; total: number; due_date: string
  status: 'vigente' | 'liquidado' | 'cancelado'; created_at: string; sale_id: string | null; notes: string | null
  cancel_reason: string | null; refund_amount: number | null; closed_at: string | null
  layaway_payments?: Array<{ amount: number }>
}

export const paidOf = (l: Layaway) => (l.layaway_payments ?? []).reduce((s, p) => s + Number(p.amount), 0)

export const useLayaways = (companyId: string, status: string) => useQuery({
  queryKey: ['layaways', companyId, status],
  queryFn: async () => {
    let q = supabase.from('layaways').select('*, layaway_payments(amount)').eq('company_id', companyId).order('created_at', { ascending: false }).limit(500)
    if (status) q = q.eq('status', status)
    const { data, error } = await q
    if (error) throw error
    return data as Layaway[]
  },
})

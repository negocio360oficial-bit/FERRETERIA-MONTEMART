import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

export type FinKind = 'gasto' | 'ingreso'
export type FinCategory = { id: string; kind: FinKind; name: string; status: 'activo' | 'inactivo' }
export type FinEntry = {
  id: string; number: string; kind: FinKind; branch_id: string; category_id: string; entry_date: string; description: string; counterpart: string | null
  amount: number; reference: string | null; session_id: string | null; status: 'aplicado' | 'anulado'; created_at: string; void_reason: string | null
  finance_categories?: { name: string } | null; payment_methods?: { name: string } | null; branches?: { name: string } | null
}
export type CashFlow = {
  from: string; to: string; inflow: number; outflow: number; net: number
  by_concept: Record<string, number>
  by_method: Array<{ kind: string; inflow: number; outflow: number }>
  days: Array<{ date: string; inflow: number; outflow: number }>
  expenses_by_category: Array<{ category: string; amount: number }>
}

export const useFinCategories = (companyId: string, kind: FinKind) => useQuery({
  queryKey: ['finance_categories', companyId, kind],
  queryFn: async () => {
    const { data, error } = await supabase.from('finance_categories').select('id, kind, name, status').eq('company_id', companyId).eq('kind', kind).order('name')
    if (error) throw error
    return data as FinCategory[]
  },
})

export const useFinEntries = (companyId: string, kind: FinKind, f: { from: string; to: string; category: string; status: string }) => useQuery({
  queryKey: ['finance_entries', companyId, kind, f],
  queryFn: async () => {
    let q = supabase.from('finance_entries').select('*, finance_categories(name), payment_methods(name), branches(name)')
      .eq('company_id', companyId).eq('kind', kind).order('entry_date', { ascending: false }).order('created_at', { ascending: false }).limit(500)
    if (f.from) q = q.gte('entry_date', f.from)
    if (f.to) q = q.lte('entry_date', f.to)
    if (f.category) q = q.eq('category_id', f.category)
    if (f.status) q = q.eq('status', f.status)
    const { data, error } = await q
    if (error) throw error
    return data as FinEntry[]
  },
})

export const useCashFlow = (companyId: string, from: string, to: string, branch: string) => useQuery({
  queryKey: ['cash_flow', companyId, from, to, branch],
  enabled: !!from && !!to,
  queryFn: async () => {
    const { data, error } = await supabase.rpc('cash_flow', { p_company: companyId, p_from: from, p_to: to, p_branch: branch || null })
    if (error) throw error
    return data as CashFlow
  },
})

/** Fecha local AAAA-MM-DD en la zona de la empresa. */
export function todayIn(timeZone: string, offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000)
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}
export const monthStart = (ymd: string) => `${ymd.slice(0, 8)}01`

import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

export type Branch = { id: string; company_id: string; code: string; name: string; address: string | null; phone: string | null; is_main: boolean; status: string }
export type Department = { id: string; company_id: string; branch_id: string | null; name: string; description: string | null; status: string }
export type Register = { id: string; company_id: string; branch_id: string; code: string; name: string; status: string }

export function useBranches(companyId: string) {
  return useQuery({
    queryKey: ['branches', companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from('branches').select('*').eq('company_id', companyId)
        .order('is_main', { ascending: false }).order('name')
      if (error) throw error
      return data as Branch[]
    },
  })
}

export const CODE_RE = /^[A-Za-z0-9_-]{1,20}$/

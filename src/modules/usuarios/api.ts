import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

export type Member = {
  member_id: string; user_id: string; full_name: string; email: string; phone: string | null
  role_id: string; role_code: string; role_name: string; status: string; all_branches: boolean
  branch_ids: string[]; default_branch_id: string | null; created_at: string
}
export type Role = { id: string; code: string; name: string; description: string | null; is_system: boolean }
export type Permission = { code: string; module: string; description: string; sort_order: number }

export const useMembers = (companyId: string) => useQuery({
  queryKey: ['members', companyId],
  queryFn: async () => {
    const { data, error } = await supabase.rpc('list_members', { p_company: companyId })
    if (error) throw error
    return data as Member[]
  },
})

export const useRoles = (companyId: string) => useQuery({
  queryKey: ['roles', companyId],
  queryFn: async () => {
    const { data, error } = await supabase.from('roles').select('id,code,name,description,is_system').eq('company_id', companyId).order('created_at')
    if (error) throw error
    return data as Role[]
  },
})

export const usePermissionsCatalog = () => useQuery({
  queryKey: ['permissions_catalog'],
  staleTime: Infinity,
  queryFn: async () => {
    const { data, error } = await supabase.from('permissions').select('*').order('sort_order')
    if (error) throw error
    return data as Permission[]
  },
})

export const MODULE_LABELS: Record<string, string> = {
  empresa: 'Empresa y sucursales', usuarios: 'Usuarios', auditoria: 'Auditoría', productos: 'Productos', inventario: 'Inventario',
  compras: 'Compras y proveedores', pos: 'Punto de venta', caja: 'Caja', ventas: 'Ventas', clientes: 'Clientes',
  facturacion: 'Facturación', finanzas: 'Finanzas', reportes: 'Reportes', sistema: 'Sistema',
}

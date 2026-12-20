import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/auth/AuthProvider'
import { DEFAULT_MONEY, type MoneySettings } from '@/lib/money'

export type BranchRef = { id: string; code: string; name: string; is_main: boolean }
export type CompanyRef = {
  company_id: string
  company_name: string
  member_id: string
  role_code: string
  role_name: string
  default_branch_id: string | null
  branches: BranchRef[]
  /** Sistema cerrado por el superadministrador (los demás usuarios pierden acceso). */
  locked?: boolean
  lock_message?: string | null
}

type CompanyState = {
  loading: boolean
  /** La lista de empresas llegó del servidor (solo entonces «sin empresas» es cierto). */
  companiesReady: boolean
  /** No se pudo obtener la lista de empresas (sin conexión, error del servidor…). */
  companiesError: unknown
  companies: CompanyRef[]
  company: CompanyRef | null
  branch: BranchRef | null
  permissions: Set<string>
  money: MoneySettings
  timezone: string
  can: (perm: string | string[]) => boolean
  selectCompany: (id: string) => void
  selectBranch: (id: string) => void
  refresh: () => Promise<void>
}

const CompanyContext = createContext<CompanyState | null>(null)

// Solo se recuerda la PREFERENCIA de empresa/sucursal activa en el navegador;
// los datos y permisos se consultan siempre al servidor.
const PREF_KEY = 'erp.pref.v1'
type Pref = { companyId?: string; branchId?: string }
const readPref = (): Pref => {
  try { return JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as Pref } catch { return {} }
}
const writePref = (p: Pref) => localStorage.setItem(PREF_KEY, JSON.stringify(p))

export function CompanyProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const [pref, setPref] = useState<Pref>(readPref)

  const ctxQuery = useQuery({
    queryKey: ['my_context', user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_context')
      if (error) throw error
      return (data ?? []) as CompanyRef[]
    },
    // Se re-consulta periódicamente para que un cierre del sistema
    // expulse a los usuarios conectados sin esperar a que recarguen.
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  })

  const companies = useMemo(() => ctxQuery.data ?? [], [ctxQuery.data])
  const company = companies.find((c) => c.company_id === pref.companyId) ?? companies[0] ?? null
  const branch =
    company?.branches.find((b) => b.id === pref.branchId) ??
    company?.branches.find((b) => b.id === company.default_branch_id) ??
    company?.branches[0] ??
    null

  const permsQuery = useQuery({
    queryKey: ['my_permissions', company?.company_id],
    enabled: !!company,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_permissions', { p_company: company!.company_id })
      if (error) throw error
      return new Set<string>((data ?? []) as string[])
    },
  })

  const settingsQuery = useQuery({
    queryKey: ['company_settings', company?.company_id],
    enabled: !!company,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('company_settings')
        .select('currency_symbol,currency_decimals,timezone')
        .eq('company_id', company!.company_id)
        .single()
      if (error) throw error
      return data
    },
  })

  // Registrar inicio de sesión una vez por sesión de navegador.
  useEffect(() => {
    if (!user || !company) return
    const key = `erp.login.logged.${user.id}`
    if (sessionStorage.getItem(key)) return
    // Las consultas de supabase-js solo se envían al esperarlas (then/await):
    // marcar como registrado únicamente si el servidor lo confirmó.
    void supabase.rpc('log_client_event', { p_company: company.company_id, p_action: 'inicio_sesion' })
      .then(({ error }) => { if (!error) sessionStorage.setItem(key, '1') })
  }, [user, company])

  const permissions = permsQuery.data ?? new Set<string>()
  const can = useCallback(
    (perm: string | string[]) => (Array.isArray(perm) ? perm.some((p) => permissions.has(p)) : permissions.has(perm)),
    [permissions],
  )

  const value: CompanyState = {
    loading: ctxQuery.isLoading || (!!company && permsQuery.isLoading),
    companiesReady: ctxQuery.isSuccess,
    companiesError: ctxQuery.error,
    companies,
    company,
    branch,
    permissions,
    money: settingsQuery.data
      ? { symbol: settingsQuery.data.currency_symbol, decimals: settingsQuery.data.currency_decimals }
      : DEFAULT_MONEY,
    timezone: settingsQuery.data?.timezone ?? 'America/Managua',
    can,
    selectCompany(id) {
      const next = { companyId: id }
      writePref(next)
      setPref(next)
    },
    selectBranch(id) {
      const next = { ...pref, companyId: company?.company_id, branchId: id }
      writePref(next)
      setPref(next)
    },
    async refresh() {
      await qc.invalidateQueries({ queryKey: ['my_context'] })
      await qc.invalidateQueries({ queryKey: ['my_permissions'] })
    },
  }

  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>
}

export function useCompany() {
  const ctx = useContext(CompanyContext)
  if (!ctx) throw new Error('useCompany debe usarse dentro de CompanyProvider')
  return ctx
}

/** Variante que exige empresa seleccionada (dentro del panel). */
export function useActiveCompany() {
  const ctx = useCompany()
  if (!ctx.company) throw new Error('No hay empresa activa')
  return { ...ctx, company: ctx.company, companyId: ctx.company.company_id }
}

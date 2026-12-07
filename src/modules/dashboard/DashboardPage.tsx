import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Building2, CreditCard, ShieldAlert, Users } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { formatDateTime } from '@/lib/money'
import { Card, PageHeader, Spinner } from '@/components/ui'
import { CURRENT_PHASE } from '@/layout/nav'

function Stat({ icon: Icon, label, value, to }: { icon: typeof Users; label: string; value: number | string; to?: string }) {
  const body = (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="rounded-lg bg-brand-50 p-2 text-brand-700"><Icon className="size-5" /></div>
      <div><div className="text-2xl font-bold text-slate-900">{value}</div><div className="text-sm text-slate-500">{label}</div></div>
    </div>
  )
  return to ? <Link to={to} className="block hover:opacity-90">{body}</Link> : body
}

export default function DashboardPage() {
  const { companyId, company, branch, can, timezone } = useActiveCompany()

  const counts = useQuery({
    queryKey: ['dash_counts', companyId],
    queryFn: async () => {
      const head = { count: 'exact' as const, head: true }
      const [b, r] = await Promise.all([
        supabase.from('branches').select('id', head).eq('company_id', companyId).eq('status', 'activo'),
        supabase.from('registers').select('id', head).eq('company_id', companyId).eq('status', 'activo'),
      ])
      const members = can('usuarios.ver') ? await supabase.rpc('list_members', { p_company: companyId }) : { data: null }
      return {
        branches: b.count ?? 0,
        registers: r.count ?? 0,
        users: members.data ? (members.data as { status: string }[]).filter((m) => m.status === 'activo').length : null,
      }
    },
  })

  const security = useQuery({
    queryKey: ['dash_security', companyId],
    enabled: can('auditoria.ver'),
    queryFn: async () => {
      const { data, error } = await supabase.from('audit_logs').select('id,created_at,action,module')
        .eq('company_id', companyId).eq('event_type', 'security').order('created_at', { ascending: false }).limit(5)
      if (error) throw error
      return data
    },
  })

  return (
    <>
      <PageHeader title={`Bienvenido · ${company.company_name}`} subtitle={`Sucursal activa: ${branch?.name ?? '—'} · Rol: ${company.role_name}`} />
      {counts.isLoading ? <Spinner /> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat icon={Building2} label="Sucursales activas" value={counts.data?.branches ?? 0} to="/sucursales" />
          <Stat icon={CreditCard} label="Cajas registradas" value={counts.data?.registers ?? 0} to="/cajas" />
          {counts.data?.users != null && <Stat icon={Users} label="Usuarios activos" value={counts.data.users} to="/usuarios" />}
        </div>
      )}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {can('auditoria.ver') && (
          <Card title={<span className="flex items-center gap-2"><ShieldAlert className="size-4 text-red-600" /> Eventos de seguridad recientes</span>}
            actions={<Link to="/bitacora" className="text-sm text-brand-700 hover:underline">Ver bitácora</Link>}>
            {security.isLoading ? <Spinner /> : security.data?.length ? (
              <ul className="divide-y divide-slate-100 text-sm">
                {security.data.map((e) => (
                  <li key={e.id} className="flex justify-between gap-2 py-2">
                    <span>{e.action.replace(/_/g, ' ')} · <span className="text-slate-500">{e.module}</span></span>
                    <span className="whitespace-nowrap text-slate-500">{formatDateTime(e.created_at, timezone)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-500">Sin eventos de seguridad.</p>}
          </Card>
        )}
        <Card title="Estado de implementación">
          <p className="text-sm text-slate-600">
            Fase actual: <b>{CURRENT_PHASE}</b> (fundamentos: empresa, sucursales, usuarios, permisos y auditoría).
            Los indicadores de ventas, caja, inventario y cuentas se agregarán aquí cuando sus módulos estén
            operativos (Fases 2 a 5), siempre calculados desde la base de datos.
          </p>
        </Card>
      </div>
    </>
  )
}

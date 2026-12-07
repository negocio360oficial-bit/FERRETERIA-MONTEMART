import { useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { LogOut, Menu, X } from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'
import { NAV, CURRENT_PHASE } from './nav'
import { useCompany } from '@/context/CompanyProvider'
import { useAuth } from '@/auth/AuthProvider'
import { supabase } from '@/lib/supabase'
import { cx, Select, useConfirm } from '@/components/ui'

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { can } = useCompany()
  return (
    <nav className="flex flex-col gap-4 p-3 text-sm" aria-label="Menú principal">
      {NAV.map((g) => {
        const items = g.items.filter((i) => !i.perms || can(i.perms))
        if (items.length === 0) return null
        return (
          <div key={g.label}>
            <p className="mb-1 flex items-center gap-2 px-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <g.icon className="size-4" /> {g.label}
            </p>
            <ul className="flex flex-col">
              {items.map((i) =>
                i.to && i.phase <= CURRENT_PHASE ? (
                  <li key={i.label}>
                    <NavLink to={i.to} end={i.to === '/'} onClick={onNavigate}
                      className={({ isActive }) => cx('block rounded-md px-2 py-2', isActive ? 'bg-accent-500 font-medium text-white' : 'text-slate-200 hover:bg-white/10')}>
                      {i.label}
                    </NavLink>
                  </li>
                ) : (
                  <li key={i.label} className="flex items-center justify-between rounded-md px-2 py-2 text-slate-500" title="Módulo planificado, aún no disponible">
                    <span>{i.label}</span>
                    <span className="rounded bg-white/5 px-1.5 text-[10px] uppercase">Fase {i.phase}</span>
                  </li>
                ),
              )}
            </ul>
          </div>
        )
      })}
    </nav>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { company, companies, branch, selectBranch, selectCompany } = useCompany()
  const { user, signOut } = useAuth()
  const confirm = useConfirm()
  const location = useLocation()

  async function logout() {
    if (!(await confirm({ title: 'Cerrar sesión', message: '¿Desea cerrar su sesión?', confirmText: 'Cerrar sesión' }))) return
    await supabase.rpc('log_client_event', { p_company: company?.company_id ?? null, p_action: 'cierre_sesion' })
    sessionStorage.clear()
    await signOut()
  }

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside className="no-print hidden w-64 shrink-0 flex-col bg-brand-900 lg:flex">
        <div className="flex h-16 items-center justify-center border-b-2 border-accent-500 bg-black px-3"><BrandLogo dark className="h-12 w-auto text-lg" /></div>
        <div className="flex-1 overflow-y-auto"><Sidebar /></div>
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-slate-900/60" />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-brand-900" onClick={(e) => e.stopPropagation()}>
            <div className="flex h-14 items-center justify-between border-b border-white/10 px-4 font-bold text-white">
              <BrandLogo dark className="h-10 w-auto text-base" />
              <button onClick={() => setOpen(false)} aria-label="Cerrar menú" className="p-2"><X className="size-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto"><Sidebar onNavigate={() => setOpen(false)} /></div>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-14 shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 sm:px-4">
          <button className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Abrir menú">
            <Menu className="size-5" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {companies.length > 1 ? (
              <Select aria-label="Empresa" className="max-w-48" value={company?.company_id} onChange={(e) => selectCompany(e.target.value)}>
                {companies.map((c) => <option key={c.company_id} value={c.company_id}>{c.company_name}</option>)}
              </Select>
            ) : (
              <span className="hidden truncate font-semibold text-slate-800 sm:inline">{company?.company_name}</span>
            )}
            {company && company.branches.length > 0 && (
              <Select aria-label="Sucursal" className="max-w-52" value={branch?.id} onChange={(e) => selectBranch(e.target.value)}>
                {company.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            )}
          </div>
          <div className="hidden text-right text-xs leading-tight sm:block">
            <div className="font-medium text-slate-700">{user?.email}</div>
            <div className="text-slate-500">{company?.role_name}</div>
          </div>
          <button onClick={logout} className="rounded-md p-2 text-red-600 hover:bg-red-50" title="Cerrar sesión" aria-label="Cerrar sesión">
            <LogOut className="size-5" />
          </button>
        </header>
        <main key={location.pathname} className="flex-1 overflow-y-auto p-3 sm:p-6">{children}</main>
      </div>
    </div>
  )
}

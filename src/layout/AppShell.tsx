import { useEffect, useState, type ReactNode } from 'react'
import { displayLogin } from '@/lib/usuario'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { Building2, Home, Lock, LockOpen, Menu, Power, User, Wifi, WifiOff, X } from 'lucide-react'
import { BrandLogo } from '@/components/BrandLogo'
import { PANEL, tileEnabled } from './nav'
import { useCompany } from '@/context/CompanyProvider'
import { useAuth } from '@/auth/AuthProvider'
import { supabase } from '@/lib/supabase'
import { cx, Select, useConfirm, useToast } from '@/components/ui'
import { assertRpcOk, friendlyError } from '@/lib/errors'
import { unsentBeforeLeaving } from '@/modules/offline/sync'
import { DownloadWindowsLink, OldDesktopNotice, isDesktopApp } from '@/lib/desktop'
import { servidorLocal } from '@/lib/servidor'
import { deactivateSnapshot } from '@/modules/offline/storage'
import { NubeSyncEstado, TiendaActivaAviso } from '@/modules/empresa/SyncEstado'
import { SinInternetAviso } from '@/modules/empresa/TiendaConexion'

/** Título de la sección según la ruta (se toma de los botones del panel). */
function sectionTitle(pathname: string) {
  if (pathname === '/') return 'Administración de la sucursal'
  const special: Array<[RegExp, string]> = [
    [/^\/productos\/importar/, 'Importar productos'], [/^\/productos\/nuevo/, 'Nuevo producto'], [/^\/productos\/.+/, 'Editar producto'],
    [/^\/inventario\/nuevo\/entrada/, 'Recepción de mercancía'], [/^\/inventario\/nuevo\/salida/, 'Salida de mercancía'],
    [/^\/inventario\/nuevo\/ajuste/, 'Ajuste de inventario'], [/^\/inventario\/nuevo\/traslado/, 'Traslados'],
    [/^\/inventario\/fisico/, 'Inventario físico'], [/^\/catalogos/, 'Catálogos de productos'],
    [/^\/cxc\/abonos/, 'Catálogo de abonos'], [/^\/cxc\/.+/, 'Estado de cuenta'],
    [/^\/compras\/ordenes\/nueva/, 'Nueva orden de compra'], [/^\/compras\/nueva/, 'Registrar compra'], [/^\/cxp\/.+/, 'Estado de cuenta del proveedor'],
  ]
  const hit = special.find(([re]) => re.test(pathname))
  if (hit) return hit[1]
  for (const tab of PANEL) for (const t of tab.tiles) if (t.to && t.to.split('?')[0] === pathname) return t.label
  return 'Ferretería MonteMart'
}

function Clock() {
  const { timezone } = useCompany()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t) }, [])
  return <span>{now.toLocaleString('es-NI', { timeZone: timezone, dateStyle: 'short', timeStyle: 'short' })}</span>
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  return online
}

/** Menú completo (cajón lateral) con los mismos botones del panel. */
function MenuDrawer({ onClose }: { onClose: () => void }) {
  const { can } = useCompany()
  return (
    <div className="fixed inset-0 z-40" onClick={onClose}>
      <div className="absolute inset-0 bg-slate-900/50" />
      <aside className="absolute inset-y-0 left-0 flex w-80 max-w-[88vw] flex-col bg-white shadow-xl" onClick={(e) => e.stopPropagation()} aria-label="Menú">
        <div className="flex h-14 items-center justify-between bg-blue-700 px-3 text-white">
          <span className="font-semibold">Menú</span>
          <button onClick={onClose} aria-label="Cerrar menú" className="rounded p-2 hover:bg-white/10"><X className="size-5" /></button>
        </div>
        <nav className="flex-1 overflow-y-auto p-2 text-sm">
          <NavLink to="/" end onClick={onClose} className={({ isActive }) => cx('flex items-center gap-2 rounded px-2 py-2 font-medium', isActive ? 'bg-blue-50 text-blue-700' : 'hover:bg-slate-100')}>
            <Home className="size-4" /> Panel principal
          </NavLink>
          {PANEL.map((tab) => {
            const tiles = tab.tiles.filter((t) => can(t.perms))
            if (tiles.length === 0) return null
            return (
              <div key={tab.key} className="mt-3">
                <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{tab.label}</p>
                {tiles.map((t) => tileEnabled(t) ? (
                  <Link key={t.label} to={t.to!} onClick={onClose} className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-slate-100">
                    <t.icon className={cx('size-4', t.color)} /> {t.label}
                  </Link>
                ) : (
                  <span key={t.label} className="flex items-center gap-2 px-2 py-1.5 text-slate-400" title="Módulo planificado, aún no disponible">
                    <t.icon className="size-4" /> {t.label} <span className="ml-auto rounded bg-slate-100 px-1.5 text-[10px] uppercase">Fase {t.phase}</span>
                  </span>
                ))}
              </div>
            )
          })}
        </nav>
      </aside>
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { company, companies, branch, selectBranch, selectCompany, refresh } = useCompany()
  const { user, signOut } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()
  const [lockBusy, setLockBusy] = useState(false)
  const isSuper = company?.role_code === 'superadmin'

  // Cierre/apertura del sistema: el servidor valida que sea superadministrador.
  async function toggleLock() {
    if (!company) return
    const closing = !company.locked
    const ok = await confirm(closing
      ? { title: 'Cerrar sistema', danger: true, confirmText: 'Cerrar sistema',
          message: 'Todos los demás usuarios perderán el acceso de inmediato (en menos de un minuto se les mostrará "Sistema cerrado"). Solo el superadministrador podrá seguir trabajando. ¿Desea continuar?' }
      : { title: 'Abrir sistema', confirmText: 'Abrir sistema', message: 'Los usuarios podrán volver a ingresar y trabajar. ¿Desea continuar?' })
    if (!ok) return
    setLockBusy(true)
    try {
      const { data, error } = await supabase.rpc('set_system_lock', { p_company: company.company_id, p_locked: closing, p_message: null })
      if (error) throw error
      assertRpcOk(data)
      await refresh()
      toast.success(closing ? 'Sistema cerrado para los demás usuarios' : 'Sistema abierto')
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setLockBusy(false)
    }
  }
  const location = useLocation()
  const online = useOnline()
  const isHome = location.pathname === '/'

  async function logout() {
    if (user) {
      const left = await unsentBeforeLeaving(user.id)
      if (left.pending) {
        await confirm({ title: 'Ventas sin enviar', message: `Hay ${left.pending} venta(s) hechas sin conexión que todavía no llegan al servidor. Espere a que vuelva el internet y se envíen antes de cerrar sesión; si cierra ahora no se podrán enviar.`, confirmText: 'Entendido' })
        return
      }
    }
    if (!(await confirm({ title: 'Cerrar sesión', message: '¿Desea cerrar su sesión?', confirmText: 'Cerrar sesión' }))) return
    await deactivateSnapshot().catch(() => undefined)
    await supabase.rpc('log_client_event', { p_company: company?.company_id ?? null, p_action: 'cierre_sesion' })
    sessionStorage.clear()
    await signOut()
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-200">
      <header className="no-print shrink-0 border-b-4 border-accent-500 bg-gradient-to-r from-blue-800 to-blue-600 text-white">
        <div className="flex min-h-14 items-center gap-2 px-2 sm:px-3">
          <button className="rounded-md p-2 hover:bg-white/15" onClick={() => setOpen(true)} aria-label="Abrir menú"><Menu className="size-6" /></button>
          {!isHome && (
            <Link to="/" className="flex items-center gap-1 rounded-md px-2 py-1.5 text-sm font-medium hover:bg-white/15" title="Volver al panel principal">
              <Home className="size-5" /> <span className="hidden sm:inline">Panel</span>
            </Link>
          )}
          {isSuper ? (
            <button onClick={toggleLock} disabled={lockBusy}
              className={cx('flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium disabled:opacity-60',
                company?.locked ? 'bg-red-600 hover:bg-red-700' : 'hover:bg-white/15')}
              title={company?.locked ? 'Sistema CERRADO para los demás usuarios. Clic para abrirlo.' : 'Sistema abierto. Clic para cerrarlo a los demás usuarios.'}
              aria-label={company?.locked ? 'Abrir sistema' : 'Cerrar sistema'}>
              {company?.locked ? <Lock className="size-6" /> : <LockOpen className="size-6 text-emerald-300" />}
              <span className="hidden xl:inline">{company?.locked ? 'Sistema cerrado' : 'Sistema abierto'}</span>
            </button>
          ) : (
            <Lock className="hidden size-7 shrink-0 text-red-400 drop-shadow md:block" />
          )}
          <h1 className="min-w-0 flex-1 leading-tight sm:truncate">
            <span className="block truncate text-base font-light sm:inline sm:text-xl md:text-2xl">{sectionTitle(location.pathname)}</span>
            <span className="hidden text-white/60 sm:inline sm:text-xl md:text-2xl"> | </span>
            <span className="block truncate text-xs font-normal uppercase text-white/85 sm:inline sm:text-xl sm:text-white md:text-2xl">{branch?.name ?? ''}</span>
          </h1>
          <div className="hidden items-center gap-2 lg:flex">
            {companies.length > 1 && (
              <Select aria-label="Empresa" className="max-w-44 min-h-9! py-1! text-slate-800" value={company?.company_id} onChange={(e) => selectCompany(e.target.value)}>
                {companies.map((c) => <option key={c.company_id} value={c.company_id}>{c.company_name}</option>)}
              </Select>
            )}
            {company && company.branches.length > 1 && (
              <Select aria-label="Sucursal" className="max-w-48 min-h-9! py-1! text-slate-800" value={branch?.id} onChange={(e) => selectBranch(e.target.value)}>
                {company.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            )}
          </div>
          <button onClick={logout} className="flex items-center gap-2 rounded border border-white/30 bg-white/10 px-2 py-1.5 text-sm hover:bg-white/20 sm:px-3" aria-label="Cerrar sesión">
            <span className="grid size-7 place-items-center rounded-full bg-red-600 shadow"><Power className="size-4" /></span>
            <span className="hidden sm:inline">Cerrar sesión</span>
          </button>
        </div>
        {company && (companies.length > 1 || company.branches.length > 1) && (
          <div className="flex gap-2 px-2 pb-2 lg:hidden">
            {companies.length > 1 && (
              <Select aria-label="Empresa" className="min-h-9! py-1! text-slate-800" value={company.company_id} onChange={(e) => selectCompany(e.target.value)}>
                {companies.map((c) => <option key={c.company_id} value={c.company_id}>{c.company_name}</option>)}
              </Select>
            )}
            {company.branches.length > 1 && (
              <Select aria-label="Sucursal" className="min-h-9! py-1! text-slate-800" value={branch?.id} onChange={(e) => selectBranch(e.target.value)}>
                {company.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            )}
          </div>
        )}
      </header>

      {open && <MenuDrawer onClose={() => setOpen(false)} />}

      <TiendaActivaAviso companyId={company?.company_id} />
      {!online && <SinInternetAviso />}
      <OldDesktopNotice />

      <main key={location.pathname} className={cx('flex-1 overflow-y-auto', isHome ? 'p-2 sm:p-3' : 'p-3 sm:p-5')}>{children}</main>

      <footer className="no-print flex shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-slate-300 bg-slate-100 px-3 py-1 text-[11px] text-slate-600">
        <span className="flex items-center gap-1"><Building2 className="size-3" /> {company?.company_name}</span>
        <span className="hidden sm:inline">|</span>
        <span className="hidden sm:inline">SUCURSAL: {branch?.name}</span>
        <span className="hidden sm:inline">|</span>
        <span className="flex items-center gap-1"><User className="size-3" /> {displayLogin(user?.email)} · {company?.role_name}</span>
        <DownloadWindowsLink compact className="ml-auto hidden text-emerald-700 md:inline-flex" />
        <span className={cx(isDesktopApp() || servidorLocal ? 'ml-auto' : 'md:ml-0 ml-auto', 'flex items-center gap-1', online ? 'text-emerald-700' : 'font-semibold text-red-600')}
          title={servidorLocal ? 'Trabajando con el servidor de la tienda: no necesita internet' : undefined}>
          {online ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}{' '}
          {servidorLocal ? (online ? 'Servidor de la tienda' : 'Sin conexión con el servidor') : online ? 'En línea' : 'Sin conexión'}
        </span>
        <NubeSyncEstado />
        <span>|</span>
        <Clock />
        <BrandLogo className="hidden h-5 w-auto sm:block" />
      </footer>
    </div>
  )
}

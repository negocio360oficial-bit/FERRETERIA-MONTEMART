import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AlertCircle, CheckCircle2, Expand, Info, RefreshCw, Settings, ShieldCheck } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { needsReview, useOfflineInbox } from '@/modules/ventas/SinConexionPage'
import { useSyncAvisos } from '@/modules/empresa/AvisosSync'
import { BrandLogo } from '@/components/BrandLogo'
import { Button, cx, Modal } from '@/components/ui'
import { formatDateTime, formatMoney } from '@/lib/money'
import { CURRENT_PHASE, PANEL, tileEnabled, type Tile } from '@/layout/nav'
import { BarList, ColumnChart } from '@/components/charts'
import { todayIn } from '@/modules/finanzas/api'
import { useSalesByProduct, useSalesSummary } from '@/modules/reportes/api'

/** Caja con título sobre el borde (estilo de panel de escritorio). */
function GroupBox({ title, children, className, extra }: { title: string; children: ReactNode; className?: string; extra?: ReactNode }) {
  return (
    <section className={cx('rounded border border-slate-300 bg-white/90 p-2 pt-1 shadow-sm', className)}>
      <h2 className="mb-1 flex items-center gap-2 text-[15px] font-semibold text-slate-800">{title}{extra}</h2>
      {children}
    </section>
  )
}

function TileButton({ t }: { t: Tile }) {
  const body = (
    <>
      <t.icon className={cx('size-8 drop-shadow-sm', tileEnabled(t) ? t.color : 'text-slate-400')} strokeWidth={1.8} />
      <span className="line-clamp-2 text-[13px] leading-tight">{t.label}</span>
      {!tileEnabled(t) && <span className="absolute right-1 top-1 rounded bg-slate-500/80 px-1 text-[9px] font-semibold uppercase text-white">Fase {t.phase}</span>}
    </>
  )
  const cls = 'relative flex h-[86px] flex-col items-center justify-center gap-1.5 rounded-sm border px-1 text-center shadow-sm'
  return tileEnabled(t) ? (
    <Link to={t.to!} className={cx(cls, 'border-slate-400/70 bg-gradient-to-b from-slate-100 to-slate-300 text-slate-800 transition hover:border-blue-500 hover:from-blue-50 hover:to-blue-200 active:translate-y-px')}>{body}</Link>
  ) : (
    <div className={cx(cls, 'cursor-not-allowed border-slate-300 bg-slate-200/70 text-slate-400')} title="Módulo planificado; se habilitará en su fase" aria-disabled="true">{body}</div>
  )
}

// [etiqueta, clave en totals.by_kind o en totals]
const SALES_LINES: Array<[string, string]> = [['(+) En efectivo', 'k:efectivo'], ['(+) En dólares (equivalente C$)', 'k:efectivo_usd'], ['(+) Con tarjeta de crédito', 'k:tarjeta_credito'], ['(+) Con tarjeta de débito', 'k:tarjeta_debito'],
  ['(+) Con cheque', 'k:cheque'], ['(+) Con transferencia', 'k:transferencia'], ['(+) A crédito', 'k:credito'], ['(+) Abonos de clientes', 'abonos'], ['(+) Pagos de apartados', 'apartados'],
  ['(+) Ingresos generales (caja)', 'ingresos_caja'], ['(+) Entradas extraordinarias', 'entradas'], ['(-) Todas las devoluciones', 'devoluciones'], ['(-) Salidas extraordinarias', 'salidas'],
  ['(-) Gastos pagados de caja', 'gastos_caja'], ['(-) Pagos a proveedores', 'pagos_proveedores']]
type Overview = { sessions: Array<{ id: string; number: number; register_code: string; user_name: string; opened_at: string; department: string | null }>; totals: Record<string, number> & { by_kind: Record<string, number> } }

/** Eventos de seguridad que registran cambios autorizados (no denegaciones). */
const ADMIN_SECURITY_ACTIONS = ['usuario_agregado', 'acceso_modificado', 'permisos_rol_modificados', 'contrasena_cambiada']

export default function DashboardPage() {
  const { companyId, company, branch, can, money, timezone } = useActiveCompany()
  const nav = useNavigate()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [about, setAbout] = useState(false)

  const tabs = PANEL.map((p) => ({ ...p, tiles: p.tiles.filter((t) => can(t.perms)) })).filter((p) => p.tiles.length > 0)
  const tab = tabs.find((p) => p.key === params.get('p')) ?? tabs[0]

  const alerts = useQuery({
    queryKey: ['inventory_alerts', companyId, branch?.id],
    enabled: can(['inventario.ver', 'productos.ver']),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('inventory_alerts', { p_company: companyId, p_branch: branch?.id ?? null, p_days: 30 })
      if (error) throw error
      return data as { agotados: number; bajo_minimo: number; por_vencer: number; vencidos: number }
    },
  })
  const overdue = useQuery({
    queryKey: ['cartera', companyId, true],
    enabled: can('cxc.ver'),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('receivables_overview', { p_company: companyId, p_only_overdue: true })
      if (error) throw error
      return (data ?? []) as Array<{ overdue: number }>
    },
  })
  const security = useQuery({
    queryKey: ['dash_security', companyId],
    enabled: can('auditoria.ver'),
    queryFn: async () => {
      const since = new Date(Date.now() - 24 * 3600_000).toISOString()
      const { count, error } = await supabase.from('audit_logs').select('id', { count: 'exact', head: true })
        .eq('company_id', companyId).eq('event_type', 'security').gte('created_at', since)
        // Cambios de acceso hechos por un administrador también son eventos de seguridad, pero no intentos denegados.
        .not('action', 'in', `(${ADMIN_SECURITY_ACTIONS.join(',')})`)
      if (error) throw error
      return count ?? 0
    },
  })
  const stats = useQuery({
    queryKey: ['dash_stats', companyId, branch?.id],
    queryFn: async () => {
      const head = { count: 'exact' as const, head: true }
      const [p, s, r] = await Promise.all([
        can('productos.ver') ? supabase.from('products').select('id', head).eq('company_id', companyId).eq('status', 'activo') : Promise.resolve({ count: null }),
        can('proveedores.ver') ? supabase.from('suppliers').select('id', head).eq('company_id', companyId).eq('status', 'activo') : Promise.resolve({ count: null }),
        branch ? supabase.from('registers').select('id', head).eq('company_id', companyId).eq('status', 'activo').eq('branch_id', branch.id) : Promise.resolve({ count: 0 }),
      ])
      return { products: p.count, suppliers: s.count, registers: r.count ?? 0 }
    },
  })

  const overview = useQuery({
    queryKey: ['open_sessions', companyId, branch?.id],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('open_sessions_overview', { p_company: companyId, p_branch: branch?.id ?? null })
      if (error) throw error
      return data as Overview
    },
  })
  const ov = overview.data
  const lineValue = (k: string) => (k.startsWith('k:') ? ov?.totals.by_kind?.[k.slice(2)] : ov?.totals[k]) ?? 0

  const offlineInbox = useOfflineInbox(companyId, can('ventas.ver_todas'))
  const offlineToReview = (offlineInbox.data ?? []).filter(needsReview).length
  const syncAvisos = useSyncAvisos()

  type Aviso = { text: string; to?: string; tone: 'warn' | 'info' }
  const avisos: Aviso[] = []
  const a = alerts.data
  if (a?.agotados) avisos.push({ text: `Hay ${a.agotados} productos agotados.`, to: '/inventario/existencias?f=agotado', tone: 'warn' })
  if (a?.bajo_minimo) avisos.push({ text: `Se están agotando ${a.bajo_minimo} productos.`, to: '/inventario/existencias?f=bajo', tone: 'warn' })
  if (a?.por_vencer) avisos.push({ text: `Hay ${a.por_vencer} lotes por vencer en 30 días.`, to: '/lotes?f=por_vencer', tone: 'warn' })
  if (a?.vencidos) avisos.push({ text: `Hay ${a.vencidos} lotes caducados con existencia.`, to: '/lotes?f=vencidos', tone: 'warn' })
  if (overdue.data?.length) avisos.push({ text: `${overdue.data.length} clientes con crédito vencido (${formatMoney(overdue.data.reduce((t, r) => t + Number(r.overdue), 0), money)}).`, to: '/cxc?f=morosos', tone: 'warn' })
  if (offlineToReview) avisos.push({ text: `${offlineToReview} ventas hechas sin conexión necesitan revisión.`, to: '/ventas/sin-conexion', tone: 'warn' })
  if (syncAvisos.data?.length) avisos.push({ text: `${syncAvisos.data.length} avisos de las computadoras para revisar (inventario, cobros o turnos).`, to: '/configuracion', tone: 'warn' })
  if (security.data) avisos.push({ text: `${security.data} intentos no autorizados en las últimas 24 h.`, to: '/bitacora?tipo=security', tone: 'warn' })

  function refresh() { void qc.invalidateQueries() }
  function fullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen?.()
  }

  return (
    <div className="flex min-h-full flex-col gap-2">
      <div className="grid flex-1 gap-2 xl:grid-cols-[1fr_400px]">
        {/* Columna izquierda */}
        <div className="flex min-w-0 flex-col gap-2">
          <GroupBox title="Cajas activas" extra={<button onClick={refresh} title="Actualizar" aria-label="Actualizar" className="rounded-full bg-blue-600 p-1 text-white hover:bg-blue-700"><RefreshCw className="size-3" /></button>}>
            <div className="overflow-x-auto rounded-sm border border-slate-400">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="bg-slate-100 uppercase text-slate-700">
                  <tr>{['Clave caja', 'Nombre vendedor', 'Hora apertura', 'Departamento', 'Turno'].map((h) => <th key={h} className="border-r border-slate-300 px-2 py-1.5 font-semibold">{h}</th>)}</tr>
                </thead>
              </table>
              {ov?.sessions.length ? (
                <table className="w-full min-w-[520px] text-left text-xs"><tbody>
                  {ov.sessions.map((x) => (
                    <tr key={x.id} className="border-t border-slate-200 odd:bg-blue-50">
                      <td className="px-2 py-1.5 font-semibold">{x.register_code}</td><td className="px-2">{x.user_name}</td>
                      <td className="px-2">{formatDateTime(x.opened_at, timezone)}</td><td className="px-2">{x.department ?? ''}</td><td className="px-2">{x.number}</td>
                    </tr>
                  ))}
                </tbody></table>
              ) : (
                <div className="flex h-24 items-center justify-center bg-brand-800 px-3 text-center text-sm text-slate-300 xl:h-28">
                  {overview.isLoading ? 'Cargando…' : `No hay turnos abiertos${stats.data ? ` · ${stats.data.registers} caja(s) registradas en esta sucursal` : ''}.`}
                  {can('pos.vender') && <Link to="/pos" className="ml-2 text-white underline">Abrir punto de venta</Link>}
                </div>
              )}
            </div>
          </GroupBox>

          <div className="grid gap-2 md:grid-cols-2">
            <GroupBox title="Ventas de todos los turnos abiertos:">
              <ul className="text-[13px]">
                {SALES_LINES.map(([l, k], i) => (
                  <li key={l} className={cx('flex justify-between px-2 py-0.5', i % 2 === 0 && 'bg-blue-50')}>
                    <span>{l}:</span><span className="tabular-nums">{formatMoney(lineValue(k), money)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 border-t border-slate-300 px-2 pt-1 text-right text-sm font-semibold">Total vendido: {formatMoney(ov?.totals.sales_total ?? 0, money)}</p>
            </GroupBox>

            <div className="flex flex-col gap-2">
              <GroupBox title="Estadística de ventas de turnos abiertos:">
                <ul className="text-[13px]">
                  {([['Ventas totales', ov?.totals.sales_count], ['Núm. devoluciones', ov?.totals.returns_count], ['Núm. de facturas', ov?.totals.invoices_count]] as const).map(([l, v], i) => (
                    <li key={l} className={cx('flex justify-between px-2 py-1', i % 2 === 0 && 'bg-blue-50')}><span>{l}:</span><b>{v ?? 0}</b></li>
                  ))}
                  {stats.data?.products != null && <li className="flex justify-between px-2 py-1"><span>Productos activos:</span><b className="text-emerald-700">{stats.data.products}</b></li>}
                  {stats.data?.suppliers != null && <li className="flex justify-between bg-blue-50 px-2 py-1"><span>Proveedores activos:</span><b className="text-emerald-700">{stats.data.suppliers}</b></li>}
                </ul>
              </GroupBox>
              <GroupBox title="¡AVISOS!" className="flex-1">
                <ul className="flex flex-col gap-1.5 px-1 text-[13px]">
                  <li className="flex items-center gap-2 text-slate-700"><Info className="size-4 text-emerald-600" /> Sucursal: <b>{branch?.name}</b></li>
                  <li className="flex items-center gap-2 text-slate-700"><ShieldCheck className="size-4 text-blue-600" /> Datos protegidos en la nube con acceso por permisos</li>
                  {(alerts.isLoading || security.isLoading) && <li className="text-slate-400">Revisando avisos…</li>}
                  {avisos.map((v) => (
                    <li key={v.text}>
                      <Link to={v.to ?? '/'} className="flex items-center gap-2 text-amber-800 hover:underline"><AlertCircle className="size-4 shrink-0 text-red-600" /> {v.text}</Link>
                    </li>
                  ))}
                  {!alerts.isLoading && !security.isLoading && avisos.length === 0 && (
                    <li className="flex items-center gap-2 text-emerald-700"><CheckCircle2 className="size-4" /> Sin avisos pendientes.</li>
                  )}
                </ul>
              </GroupBox>
            </div>
          </div>
          {can('reportes.ventas') && <SalesTrend />}
          {/* Sistema */}
          <GroupBox title="Sistema">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: 'Acerca de', icon: Info, color: 'text-blue-600', onClick: () => setAbout(true) },
                ...(can(['configuracion.editar', 'empresa.ver']) ? [{ label: 'Configuración', icon: Settings, color: 'text-slate-600', onClick: () => nav('/configuracion') }] : []),
                { label: 'Actualizar datos', icon: RefreshCw, color: 'text-emerald-600', onClick: refresh },
                { label: 'Pantalla completa', icon: Expand, color: 'text-indigo-600', onClick: fullscreen },
              ].map((b) => (
                <button key={b.label} onClick={b.onClick}
                  className="flex h-16 w-24 flex-col items-center justify-center gap-0.5 rounded-sm border border-slate-400/70 bg-gradient-to-b from-slate-100 to-slate-300 text-[13px] text-slate-800 shadow-sm hover:border-blue-500 hover:from-blue-50 hover:to-blue-200">
                  <b.icon className={cx('size-6', b.color)} strokeWidth={1.8} />{b.label}
                </button>
              ))}
              <div className="ml-auto hidden items-center sm:flex"><BrandLogo className="h-12 w-auto" /></div>
            </div>
          </GroupBox>
        </div>

        {/* Columna derecha: botonera por pestañas */}
        <section className="order-first flex flex-col rounded border border-slate-300 bg-white/90 p-2 shadow-sm xl:order-none xl:min-h-[420px]">
          <div role="tablist" className="flex flex-wrap gap-0.5 border-b border-slate-300">
            {tabs.map((p) => (
              <button key={p.key} role="tab" aria-selected={p.key === tab?.key} onClick={() => setParams({ p: p.key }, { replace: true })}
                className={cx('-mb-px rounded-t border px-3 py-1.5 text-[15px]', p.key === tab?.key ? 'border-slate-300 border-b-white bg-white font-semibold text-blue-800' : 'border-transparent bg-slate-200 text-slate-700 hover:bg-slate-100')}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="mt-2 grid flex-1 auto-rows-min grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-4 md:grid-cols-5 xl:max-h-[calc(100dvh-190px)] xl:grid-cols-3">
            {tab?.tiles.map((t) => <TileButton key={t.label} t={t} />)}
          </div>
          {!tab && <p className="p-4 text-sm text-slate-500">Su rol no tiene módulos asignados. Pida acceso al administrador.</p>}
        </section>
      </div>

      <Modal open={about} onClose={() => setAbout(false)} title="Acerca del sistema"
        footer={<Button onClick={() => setAbout(false)}>Cerrar</Button>}>
        <div className="flex flex-col items-center gap-3 text-center text-sm text-slate-700">
          <BrandLogo className="h-20 w-auto" />
          <p><b>Sistema de gestión y punto de venta</b> de {company.company_name}.</p>
          <p>Fase en producción: <b>{CURRENT_PHASE}</b> de 6 · Empresa, usuarios, permisos, auditoría, productos, inventario, punto de venta, caja, crédito, compras, apartados, finanzas, promociones, reportes y respaldo.</p>
          <p className="text-xs text-slate-500">Base de datos PostgreSQL en la nube con seguridad por filas, bitácora inmutable y operaciones transaccionales.</p>
        </div>
      </Modal>
    </div>
  )
}

/** Tendencia de ventas (30 días) y productos más vendidos del mes, calculados en el servidor. */
function SalesTrend() {
  const { companyId, branch, money, timezone } = useActiveCompany()
  const to = todayIn(timezone)
  const from = todayIn(timezone, -29)
  const days = useSalesSummary(companyId, from, to, branch?.id ?? '', 'day')
  const top = useSalesByProduct(companyId, from, to, branch?.id ?? '')
  const byDay = new Map((days.data?.rows ?? []).map((r) => [r.key, Number(r.revenue)]))
  const series = Array.from({ length: 30 }, (_, i) => {
    const d = todayIn(timezone, i - 29)
    return { label: d.slice(8, 10), detail: d.split('-').reverse().join('/'), value: byDay.get(d) ?? 0 }
  })
  const fm = (v: number) => formatMoney(v, money)
  return (
    <GroupBox title={`Ventas de los últimos 30 días${branch ? ` · ${branch.name}` : ''}`} extra={<Link to="/reportes/ganancias" className="text-xs font-normal text-blue-700 hover:underline">Ver reporte</Link>}>
      {days.isLoading || top.isLoading ? <p className="p-4 text-sm text-slate-400">Cargando…</p> : days.error ? <p className="p-2 text-sm text-red-700">No se pudo cargar la gráfica.</p> : (
        <div className="grid gap-3 lg:grid-cols-[1fr_260px]">
          <div>
            <p className="px-1 text-xs text-slate-500">Venta diaria sin IVA, neta de devoluciones · Total {fm(Number(days.data?.totals.revenue ?? 0))} en {days.data?.totals.sales ?? 0} ventas</p>
            <ColumnChart data={series} title="Venta diaria de los últimos 30 días" format={fm} height={160} />
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase text-slate-500">Más vendidos (importe)</p>
            {top.data?.rows.length ? <BarList title="Productos más vendidos" format={fm} data={top.data.rows.slice(0, 6).map((r) => ({ label: r.description, value: Number(r.revenue) }))} />
              : <p className="text-sm text-slate-500">Sin ventas en el periodo.</p>}
          </div>
        </div>
      )}
    </GroupBox>
  )
}

import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from '@/auth/AuthProvider'
import { useCompany } from '@/context/CompanyProvider'
import { AppShell } from '@/layout/AppShell'
import { RequirePerm } from '@/components/RequirePerm'
import { ErrorBox, Spinner } from '@/components/ui'
import { friendlyError } from '@/lib/errors'
import { supabaseConfigured } from '@/lib/supabase'
import LoginPage from '@/modules/auth/LoginPage'
import ForgotPasswordPage from '@/modules/auth/ForgotPasswordPage'
import ResetPasswordPage from '@/modules/auth/ResetPasswordPage'
import CreateCompanyPage from '@/modules/onboarding/CreateCompanyPage'
import SistemaCerradoPage from '@/modules/auth/SistemaCerradoPage'
import { OfflinePos } from '@/modules/offline/OfflinePos'
import { activacion } from '@/modules/local/servicio'
import { useOnline } from '@/modules/offline/connectivity'
import { snapshotUsable } from '@/modules/offline/logic'
import { useAutoSync, useSnapshot } from '@/modules/offline/sync'
import { UpdateBanner } from '@/modules/offline/UpdateBanner'
import { IrAlServidor, SinInternetPantalla } from '@/modules/empresa/TiendaConexion'
import { isProgramaLiviano } from '@/lib/desktop'
import { useQueryClient } from '@tanstack/react-query'
import { servidorLocal } from '@/lib/servidor'
import { abrirSiempre, leerTienda, quedarseEnNube, urlServidor } from '@/lib/tienda'

const DashboardPage = lazy(() => import('@/modules/dashboard/DashboardPage'))
const EmpresaPage = lazy(() => import('@/modules/empresa/EmpresaPage'))
const ConfiguracionPage = lazy(() => import('@/modules/empresa/ConfiguracionPage'))
const SucursalesPage = lazy(() => import('@/modules/empresa/SucursalesPage'))
const DepartamentosPage = lazy(() => import('@/modules/empresa/DepartamentosPage'))
const CajasPage = lazy(() => import('@/modules/empresa/CajasPage'))
const UsuariosPage = lazy(() => import('@/modules/usuarios/UsuariosPage'))
const RolesPage = lazy(() => import('@/modules/usuarios/RolesPage'))
const BitacoraPage = lazy(() => import('@/modules/auditoria/BitacoraPage'))
const SeriesPage = lazy(() => import('@/modules/facturacion/SeriesPage'))
const ProductosPage = lazy(() => import('@/modules/productos/ProductosPage'))
const ProductoFormPage = lazy(() => import('@/modules/productos/ProductoFormPage'))
const ImportarPage = lazy(() => import('@/modules/productos/ImportarPage'))
const CatalogosPage = lazy(() => import('@/modules/productos/CatalogosPage'))
const ChecadorPage = lazy(() => import('@/modules/productos/ChecadorPage'))
const ProveedoresPage = lazy(() => import('@/modules/proveedores/ProveedoresPage'))
const ExistenciasPage = lazy(() => import('@/modules/inventario/ExistenciasPage'))
const DocumentosPage = lazy(() => import('@/modules/inventario/DocumentosPage'))
const DocumentoNuevoPage = lazy(() => import('@/modules/inventario/DocumentoNuevoPage'))
const KardexPage = lazy(() => import('@/modules/inventario/KardexPage'))
const LotesPage = lazy(() => import('@/modules/inventario/LotesPage'))
const PosPage = lazy(() => import('@/modules/pos/PosPage'))
const CortePage = lazy(() => import('@/modules/caja/CortePage'))
const MovimientosPage = lazy(() => import('@/modules/caja/MovimientosPage'))
const VentasPage = lazy(() => import('@/modules/ventas/VentasPage'))
const CotizacionesPage = lazy(() => import('@/modules/ventas/CotizacionesPage'))
const ClientesPage = lazy(() => import('@/modules/clientes/ClientesPage'))
const InventarioFisicoPage = lazy(() => import('@/modules/inventario/InventarioFisicoPage'))
const CarteraPage = lazy(() => import('@/modules/cxc/CarteraPage'))
const EstadoCuentaPage = lazy(() => import('@/modules/cxc/EstadoCuentaPage'))
const AbonosPage = lazy(() => import('@/modules/cxc/AbonosPage'))
const OrdenesPage = lazy(() => import('@/modules/compras/OrdenesPage'))
const ComprasPage = lazy(() => import('@/modules/compras/ComprasPage'))
const DocumentoCompraPage = lazy(() => import('@/modules/compras/DocumentoCompraPage'))
const CxpPage = lazy(() => import('@/modules/compras/CxpPage'))
const EstadoProveedorPage = lazy(() => import('@/modules/compras/EstadoProveedorPage'))
const ApartadosPage = lazy(() => import('@/modules/apartados/ApartadosPage'))
const MovimientosFinPage = lazy(() => import('@/modules/finanzas/MovimientosFinPage'))
const FlujoPage = lazy(() => import('@/modules/finanzas/FlujoPage'))
const PromocionesPage = lazy(() => import('@/modules/promociones/PromocionesPage'))
const CentroReportesPage = lazy(() => import('@/modules/reportes/CentroReportesPage'))
const ProductosVendidosPage = lazy(() => import('@/modules/reportes/ProductosVendidosPage'))
const GananciasPage = lazy(() => import('@/modules/reportes/GananciasPage'))
const ResultadosPage = lazy(() => import('@/modules/reportes/ResultadosPage'))
const InventarioValorPage = lazy(() => import('@/modules/reportes/InventarioValorPage'))
const FacturasPage = lazy(() => import('@/modules/ventas/FacturasPage'))
const SinConexionPage = lazy(() => import('@/modules/ventas/SinConexionPage'))
const EtiquetasPage = lazy(() => import('@/modules/productos/EtiquetasPage'))
const RespaldoPage = lazy(() => import('@/modules/empresa/RespaldoPage'))

const guard = (perms: string[], el: ReactNode) => <RequirePerm perms={perms}>{el}</RequirePerm>

/** No se pudo leer la empresa del usuario: nunca se confunde con «no tiene empresa». */
function EmpresaNoCargada({ error, onRetry }: { error: unknown; onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="grid min-h-dvh place-items-center bg-slate-100 p-4" data-testid="empresa-no-cargada">
      <div className="w-full max-w-md rounded-xl border border-slate-300 bg-white p-6 text-center shadow">
        <h1 className="text-xl font-semibold">No se pudo cargar su empresa</h1>
        <div className="mt-3 text-left"><ErrorBox error={friendlyError(error)} /></div>
        <button type="button" disabled={busy} className="mt-4 w-full rounded-lg bg-emerald-700 px-4 py-2.5 font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
          onClick={async () => { setBusy(true); try { await onRetry() } finally { setBusy(false) } }}>
          {busy ? 'Reintentando…' : 'Reintentar'}
        </button>
      </div>
    </div>
  )
}

function Private() {
  const { loading, companies, company, companiesReady, companiesError, refresh } = useCompany()
  const online = useOnline()
  // Con la copia local activada, sin internet se sigue trabajando con todo el sistema.
  const conDatos = online || activacion() != null
  const qc = useQueryClient()
  // Al volver la conexión se reintenta lo que falló (empresa, permisos…).
  useEffect(() => { if (online) void qc.refetchQueries({ predicate: (q) => q.state.status === 'error' }) }, [online, qc])
  // Sin conexión y sin los datos de la empresa: explicar qué hacer (no quedarse cargando).
  if (!conDatos && !company) return <SinInternetPantalla />
  if (loading) return <Spinner label="Cargando su empresa…" />
  // Solo se ofrece registrar una empresa si el servidor CONFIRMÓ que el usuario no tiene
  // ninguna; si la consulta falló o no terminó, se explica y se reintenta.
  if (!company && companiesError) return <EmpresaNoCargada error={companiesError} onRetry={refresh} />
  if (!companiesReady && !company) return <Spinner label="Cargando su empresa…" />
  if (companies.length === 0) return <CreateCompanyPage />
  if (company?.locked && company.role_code !== 'superadmin') return <SistemaCerradoPage message={company.lock_message} />
  return (
    <AppShell>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/empresa" element={guard(['empresa.ver', 'empresa.editar'], <EmpresaPage />)} />
          <Route path="/configuracion" element={guard(['configuracion.editar', 'empresa.ver'], <ConfiguracionPage />)} />
          <Route path="/sucursales" element={guard(['sucursales.ver', 'sucursales.administrar'], <SucursalesPage />)} />
          <Route path="/departamentos" element={guard(['departamentos.administrar', 'sucursales.ver'], <DepartamentosPage />)} />
          <Route path="/cajas" element={guard(['cajas.administrar', 'sucursales.ver'], <CajasPage />)} />
          <Route path="/usuarios" element={guard(['usuarios.ver'], <UsuariosPage />)} />
          <Route path="/roles" element={guard(['usuarios.ver', 'roles.administrar'], <RolesPage />)} />
          <Route path="/bitacora" element={guard(['auditoria.ver'], <BitacoraPage />)} />
          <Route path="/facturacion/series" element={guard(['facturacion.ver'], <SeriesPage />)} />
          <Route path="/productos" element={guard(['productos.ver'], <ProductosPage />)} />
          <Route path="/productos/nuevo" element={guard(['productos.crear'], <ProductoFormPage />)} />
          <Route path="/productos/importar" element={guard(['productos.importar'], <ImportarPage />)} />
          <Route path="/productos/:id" element={guard(['productos.ver'], <ProductoFormPage />)} />
          <Route path="/catalogos" element={guard(['productos.ver', 'productos.editar'], <CatalogosPage />)} />
          <Route path="/checador" element={guard(['productos.ver', 'pos.vender'], <ChecadorPage />)} />
          <Route path="/proveedores" element={guard(['proveedores.ver', 'proveedores.administrar'], <ProveedoresPage />)} />
          <Route path="/inventario/existencias" element={guard(['inventario.ver', 'productos.ver'], <ExistenciasPage />)} />
          <Route path="/inventario/documentos" element={guard(['inventario.ver'], <DocumentosPage />)} />
          <Route path="/inventario/nuevo/:tipo" element={guard(['inventario.entradas', 'inventario.salidas', 'inventario.ajustes', 'inventario.traslados'], <DocumentoNuevoPage />)} />
          <Route path="/inventario/kardex" element={guard(['inventario.ver'], <KardexPage />)} />
          <Route path="/inventario/fisico" element={guard(['inventario.fisico', 'inventario.ver'], <InventarioFisicoPage />)} />
          <Route path="/inventario/fisico/:id" element={guard(['inventario.fisico', 'inventario.ver'], <InventarioFisicoPage />)} />
          <Route path="/lotes" element={guard(['inventario.ver', 'productos.ver'], <LotesPage />)} />
          <Route path="/pos" element={guard(['pos.vender'], <PosPage />)} />
          <Route path="/caja/corte" element={guard(['caja.cerrar', 'caja.cerrar_ajena', 'reportes.ventas'], <CortePage />)} />
          <Route path="/caja/movimientos" element={guard(['caja.movimientos'], <MovimientosPage />)} />
          <Route path="/ventas" element={guard(['ventas.ver', 'ventas.ver_todas'], <VentasPage />)} />
          <Route path="/ventas/sin-conexion" element={guard(['ventas.ver_todas'], <SinConexionPage />)} />
          <Route path="/cotizaciones" element={guard(['pos.cotizar'], <CotizacionesPage />)} />
          <Route path="/clientes" element={guard(['clientes.ver'], <ClientesPage />)} />
          <Route path="/cxc" element={guard(['cxc.ver'], <CarteraPage />)} />
          <Route path="/cxc/abonos" element={guard(['cxc.ver'], <AbonosPage />)} />
          <Route path="/cxc/:id" element={guard(['cxc.ver'], <EstadoCuentaPage />)} />
          <Route path="/compras" element={guard(['compras.ver', 'cxp.ver'], <ComprasPage />)} />
          <Route path="/compras/nueva" element={guard(['compras.recibir'], <DocumentoCompraPage mode="compra" />)} />
          <Route path="/compras/ordenes" element={guard(['compras.ver'], <OrdenesPage />)} />
          <Route path="/compras/ordenes/nueva" element={guard(['compras.crear'], <DocumentoCompraPage key="orden" mode="orden" />)} />
          <Route path="/cxp" element={guard(['cxp.ver'], <CxpPage />)} />
          <Route path="/cxp/:id" element={guard(['cxp.ver'], <EstadoProveedorPage />)} />
          <Route path="/apartados" element={guard(['apartados.crear', 'ventas.ver_todas'], <ApartadosPage />)} />
          <Route path="/gastos" element={guard(['gastos.registrar', 'finanzas.ver'], <MovimientosFinPage key="gasto" kind="gasto" />)} />
          <Route path="/ingresos" element={guard(['ingresos.registrar', 'finanzas.ver'], <MovimientosFinPage key="ingreso" kind="ingreso" />)} />
          <Route path="/flujo" element={guard(['finanzas.ver', 'reportes.financieros'], <FlujoPage />)} />
          <Route path="/promociones" element={guard(['precios.modificar', 'productos.ver'], <PromocionesPage />)} />
          <Route path="/reportes" element={guard(['reportes.ventas', 'reportes.inventario', 'reportes.financieros', 'finanzas.ver'], <CentroReportesPage />)} />
          <Route path="/reportes/productos" element={guard(['reportes.ventas'], <ProductosVendidosPage />)} />
          <Route path="/reportes/ganancias" element={guard(['reportes.ventas'], <GananciasPage />)} />
          <Route path="/reportes/resultados" element={guard(['reportes.financieros', 'finanzas.ver'], <ResultadosPage />)} />
          <Route path="/reportes/inventario" element={guard(['reportes.inventario', 'inventario.ver'], <InventarioValorPage />)} />
          <Route path="/facturas" element={guard(['facturacion.ver'], <FacturasPage />)} />
          <Route path="/etiquetas" element={guard(['productos.ver'], <EtiquetasPage />)} />
          <Route path="/respaldo" element={guard(['respaldo.ejecutar'], <RespaldoPage />)} />
          <Route path="/restablecer" element={<ResetPasswordPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppShell>
  )
}

export default function App() {
  const { session, loading, recovering } = useAuth()
  const online = useOnline()
  const snap = useSnapshot()
  useAutoSync(session?.user.id)
  // Modo sin conexión: entra solo al perderse el internet (si esta computadora tiene un
  // turno abierto con copia vigente) y sale cuando el cajero lo decide, para no perder
  // la venta que está haciendo.
  const [offlineMode, setOfflineMode] = useState(false)
  const copiaLocal = activacion() != null
  useEffect(() => { if (!online && !copiaLocal && snapshotUsable(snap)) setOfflineMode(true) }, [online, snap, copiaLocal])
  // Empresa con servidor de la tienda: sin internet (o siempre, si se eligió en esta
  // computadora) la caja pasa a ese servidor, que funciona completo sin internet.
  const [quedarse, setQuedarse] = useState(quedarseEnNube)
  // El programa nuevo (versión 4) trabaja con su propia copia: nunca manda al servidor anterior.
  const urlTienda = servidorLocal || quedarse || copiaLocal || isProgramaLiviano() ? null : urlServidor(leerTienda())
  if (!supabaseConfigured) {
    return (
      <div className="mx-auto mt-20 max-w-lg p-4">
        <ErrorBox error={friendlyError({ message: 'Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (ver .env.example).' })} />
      </div>
    )
  }
  if (urlTienda && (abrirSiempre() || !online) && !(offlineMode && snapshotUsable(snap))) {
    return <IrAlServidor url={urlTienda} motivo={online ? 'siempre' : 'sin_internet'} onQuedarse={() => setQuedarse(true)} />
  }
  if (offlineMode && snapshotUsable(snap)) {
    return <><UpdateBanner /><OfflinePos snap={snap} onExit={online ? () => setOfflineMode(false) : undefined} /></>
  }
  if (loading) return <Spinner />
  return (
    <HashRouter>
      <UpdateBanner />
      {recovering ? (
        <ResetPasswordPage />
      ) : session ? (
        <Private />
      ) : (
        <Routes>
          <Route path="/recuperar" element={<ForgotPasswordPage />} />
          <Route path="*" element={<LoginPage />} />
        </Routes>
      )}
    </HashRouter>
  )
}

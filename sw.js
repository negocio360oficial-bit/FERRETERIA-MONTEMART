/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '4a5f1ae6b87f'
const FILES = ["./assets/AbonoModal-BAUFRqBd.js","./assets/AbonosPage-BymboVtq.js","./assets/ApartadosPage-BKLS3lW6.js","./assets/BitacoraPage-Z2KrY6UK.js","./assets/CajasPage-CPffLYK4.js","./assets/CarteraPage-zA7Ox3h1.js","./assets/CashMovementModal-utTQPyjG.js","./assets/CatalogosPage-ozne1ERu.js","./assets/CentroReportesPage-CimY_6D1.js","./assets/ChecadorPage-BHQVbshP.js","./assets/ClientesPage-BvSD-nFt.js","./assets/ComprasPage-DPSb1vZZ.js","./assets/ConfiguracionPage-VUKQ1DC9.js","./assets/CortePage-ABl-VYip.js","./assets/CotizacionesPage-V4lrLzqz.js","./assets/CustomerModal-B77LS9n6.js","./assets/CxpPage-n3Adxhbm.js","./assets/DashboardPage-LTeDD4MM.js","./assets/DepartamentosPage-CXO0xl8X.js","./assets/DocumentoCompraPage-7MabKbyT.js","./assets/DocumentoNuevoPage-CS7wZts1.js","./assets/DocumentosPage-BIfCSRwc.js","./assets/EmpresaPage-qgnFHiDI.js","./assets/EstadoCuentaPage-ChzKorm4.js","./assets/EstadoProveedorPage-ByWtHX3p.js","./assets/EtiquetasPage-BrazzFLK.js","./assets/ExistenciasPage-BqT12siF.js","./assets/FacturasPage-9Fsvt1NB.js","./assets/FlujoPage-CwKimakk.js","./assets/GananciasPage-DWUdrDLv.js","./assets/ImportarPage-DXAjot_8.js","./assets/InventarioFisicoPage-ouJqN-da.js","./assets/InventarioValorPage-CnohaebQ.js","./assets/KardexPage-DwzF7lUk.js","./assets/LotesPage-D-97NaOx.js","./assets/MovimientosFinPage-Box11pVi.js","./assets/MovimientosPage-BMMPtq7a.js","./assets/OrdenesPage-CO7_G36n.js","./assets/PagoProveedorModal-DmqCSEBH.js","./assets/PosPage-E4Xsr3VT.js","./assets/ProductPicker-UUvI1Um9.js","./assets/ProductoFormPage-BzS92K6L.js","./assets/ProductosPage-Vye8IKNx.js","./assets/ProductosVendidosPage-D-VcO93V.js","./assets/PromocionesPage-CiGwyZH1.js","./assets/ProveedoresPage-CZAOcdUO.js","./assets/RespaldoPage-isBnmXx6.js","./assets/ResultadosPage-CVUd4zQo.js","./assets/RolesPage-CW5kw8Ru.js","./assets/SeriesPage-DENuGSJZ.js","./assets/SinConexionPage-ZjadySRM.js","./assets/SucursalesPage-DI4XEZkX.js","./assets/TipoCambio-CNZ4UEo1.js","./assets/UsuariosPage-DaL6rHKu.js","./assets/VentasPage-CNT81ZCu.js","./assets/VoidPaymentModal-BFlBOJBF.js","./assets/api-ByUH5be3.js","./assets/api-CVHLaPFq.js","./assets/api-CipfT19x.js","./assets/api-Dvrtd1wH.js","./assets/api-ReYC56Sd.js","./assets/api-u1sLt8sZ.js","./assets/api-wwUGzqdS.js","./assets/arrow-left-D-hy6f_M.js","./assets/ban-BRWAAQH7.js","./assets/charts-BQR_VZCR.js","./assets/common-Bus0Gkf8.js","./assets/file-up-u7T6MuXw.js","./assets/images-lrDKjy47.js","./assets/index-BOcaktT8.css","./assets/index-BT0A4BFi.js","./assets/search-DhjrOjoj.js","./assets/useMutation-CPzUnfry.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
const CACHE = 'montemart-' + VERSION

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('montemart-') && k !== CACHE) await caches.delete(k)
    await self.clients.claim()
  })())
})

// La aplicación pide aplicar la actualización cuando el usuario lo acepta.
self.addEventListener('message', (event) => { if (event.data === 'APLICAR_ACTUALIZACION') self.skipWaiting() })

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.includes('/descargas/')) return // instalador de Windows: directo de internet
  // Páginas: primero internet (para ver cambios); sin internet, la copia guardada.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const ctrl = new AbortController()
        const t = setTimeout(() => ctrl.abort(), 5000)
        const res = await fetch(req, { signal: ctrl.signal })
        clearTimeout(t)
        return res
      } catch {
        return (await caches.match('./index.html', { cacheName: CACHE })) || (await caches.match(req)) || Response.error()
      }
    })())
    return
  }
  // Archivos del sistema: la copia guardada; si no está, internet.
  event.respondWith((async () => (await caches.match(req)) || fetch(req))())
})

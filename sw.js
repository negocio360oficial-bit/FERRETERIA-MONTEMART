/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '233ec6e8645a'
const FILES = ["./assets/AbonoModal-DnzSv-fl.js","./assets/AbonosPage-D8JUYC_d.js","./assets/ApartadosPage-Gl67EyyK.js","./assets/AvisosSync-DA9i3kMi.js","./assets/BitacoraPage-CzSJfr_c.js","./assets/CajasPage-f-NHYmQ4.js","./assets/CarteraPage-DRMrJWE8.js","./assets/CashMovementModal-DMNwzU5D.js","./assets/CatalogosPage-B2giGdLx.js","./assets/CentroReportesPage-uLaUPRjk.js","./assets/ChecadorPage-N4osdoxQ.js","./assets/ClientesPage-DawV9KAu.js","./assets/ComprasPage-Czog4fi8.js","./assets/ConfiguracionPage-CPZBJzkL.js","./assets/CortePage-CyOHS3lm.js","./assets/CotizacionesPage-DJll_Nh_.js","./assets/CustomerModal-DcC0u9_i.js","./assets/CxpPage-CP_0HZyP.js","./assets/DashboardPage-BBGG7pPw.js","./assets/DepartamentosPage-DX_ECTAy.js","./assets/DocumentoCompraPage-DclY6uMG.js","./assets/DocumentoNuevoPage-aoIQvM_V.js","./assets/DocumentosPage-249RHrQF.js","./assets/EmpresaPage-BgKShbkG.js","./assets/EstadoCuentaPage-ZRr1QAtB.js","./assets/EstadoProveedorPage-i-r7SkfW.js","./assets/EtiquetasPage-BmzAnOGP.js","./assets/ExistenciasPage-Cr1fHkeE.js","./assets/FacturasPage-CAgAOk-N.js","./assets/FlujoPage-BbZauDO1.js","./assets/GananciasPage-CTGxopb4.js","./assets/ImportarPage-B5__OCDh.js","./assets/InventarioFisicoPage-DUrsQYnQ.js","./assets/InventarioValorPage-Bvmwv1kQ.js","./assets/KardexPage-DkyvFeKm.js","./assets/LotesPage-CZ_TORBG.js","./assets/MovimientosFinPage-Cd9ouIDt.js","./assets/MovimientosPage-CGqISG4v.js","./assets/OrdenesPage-BRx38nRv.js","./assets/PagoProveedorModal-DXfLwPRl.js","./assets/PosPage-CnSKCO2R.js","./assets/ProductPicker-BdcmDsOf.js","./assets/ProductoFormPage-Av0LFQXk.js","./assets/ProductosPage-CS5G0l8Y.js","./assets/ProductosVendidosPage-BwVulgXU.js","./assets/PromocionesPage-C4wUCcbr.js","./assets/ProveedoresPage-CbR4bgF9.js","./assets/RespaldoPage-JaI7g3r6.js","./assets/ResultadosPage-Bj_a28hK.js","./assets/RolesPage-BgzsUCTR.js","./assets/SeriesPage-DjLYvEW_.js","./assets/SinConexionPage-DPe3RQQD.js","./assets/SucursalesPage-ClYhXQtZ.js","./assets/TipoCambio-iEmO6OpZ.js","./assets/UsuariosPage-D6v03Ayt.js","./assets/VentasPage-DQgTzvWz.js","./assets/VoidPaymentModal-R7G-I4Gh.js","./assets/api-B8NOA8XW.js","./assets/api-CdHTFUe2.js","./assets/api-D-x5y06b.js","./assets/api-DCktL5sU.js","./assets/api-DMWudoPx.js","./assets/api-Dc54cBNv.js","./assets/api-SHNaDDVO.js","./assets/arrow-left-Djb76lAE.js","./assets/ban-D1jSqx9n.js","./assets/charts-CJlQ711D.js","./assets/common-CiVOnOZk.js","./assets/file-up-D8xBJBmX.js","./assets/images-S2-btJol.js","./assets/index-DEysAOcZ.css","./assets/index-zhoAflU_.js","./assets/search-7ki1g_cE.js","./assets/useMutation-D4EF6zxF.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

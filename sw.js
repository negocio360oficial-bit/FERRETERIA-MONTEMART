/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = 'c06ebe7a00a0'
const FILES = ["./assets/AbonoModal-t5BP8D7m.js","./assets/AbonosPage-B7sfiNxa.js","./assets/ApartadosPage-B4Udd-xH.js","./assets/BitacoraPage-DUhLZ1QL.js","./assets/CajasPage-BmgPyWom.js","./assets/CarteraPage-QYKs04Hv.js","./assets/CashMovementModal-JZIKor_R.js","./assets/CatalogosPage-BSFzVLlg.js","./assets/CentroReportesPage-bgnaJprL.js","./assets/ChecadorPage-DG0Ts9u5.js","./assets/ClientesPage-CRscT3PQ.js","./assets/ComprasPage-BWLNlx3t.js","./assets/ConfiguracionPage-D_zZuDeD.js","./assets/CortePage-BuAW-cHX.js","./assets/CotizacionesPage-Bq70GeD0.js","./assets/CustomerModal-Dec1-0SF.js","./assets/CxpPage-aiVAi1hA.js","./assets/DashboardPage-D8QphQ10.js","./assets/DepartamentosPage-CKlX5C_4.js","./assets/DocumentoCompraPage-D8LIzUue.js","./assets/DocumentoNuevoPage-Da0psnn0.js","./assets/DocumentosPage-BUbDiGMr.js","./assets/EmpresaPage-DsfLQN_9.js","./assets/EstadoCuentaPage-pEZZ2eu6.js","./assets/EstadoProveedorPage-DibaVcwa.js","./assets/EtiquetasPage-BHAUhHcy.js","./assets/ExistenciasPage-DWynYvC6.js","./assets/FacturasPage--wDBe_jH.js","./assets/FlujoPage-BgEVYn5-.js","./assets/GananciasPage-CGaZi5Dq.js","./assets/ImportarPage-B7cfs_LP.js","./assets/InventarioFisicoPage-oCzk7CVf.js","./assets/InventarioValorPage--qmPx3p-.js","./assets/KardexPage-BkAnE1-h.js","./assets/LotesPage-BDAsNF6y.js","./assets/MovimientosFinPage-BqZXG_9g.js","./assets/MovimientosPage-l3TzWggR.js","./assets/OrdenesPage-CDTf0XzZ.js","./assets/PagoProveedorModal-BJR7Z1Qv.js","./assets/PosPage-DAZsnoA_.js","./assets/ProductPicker-x7s7e67J.js","./assets/ProductoFormPage-BAB3FB2U.js","./assets/ProductosPage-RU91mJUF.js","./assets/ProductosVendidosPage-DJbzECnX.js","./assets/PromocionesPage-Bm6ZL7sJ.js","./assets/ProveedoresPage-aS34Ek3f.js","./assets/RespaldoPage-DCBFYani.js","./assets/ResultadosPage-BrfkOOdd.js","./assets/RolesPage-BvyDCxFp.js","./assets/SeriesPage-DZcdF1II.js","./assets/SinConexionPage-BwgbNIZD.js","./assets/SucursalesPage-CEQ-okis.js","./assets/TipoCambio-8EzboLvo.js","./assets/UsuariosPage-CKHPaOKo.js","./assets/VentasPage-ZcIs3qzk.js","./assets/VoidPaymentModal-CFDXajUU.js","./assets/api-B7nXwIUi.js","./assets/api-BK68UWLF.js","./assets/api-BMAp0B8E.js","./assets/api-CCwl5AjD.js","./assets/api-CORXr-ia.js","./assets/api-CQZ2i-h7.js","./assets/api-e7qFLfEF.js","./assets/arrow-left-Bp3ye0mt.js","./assets/ban-DyCxbCLF.js","./assets/charts-CokH4OfV.js","./assets/common-yajkBqde.js","./assets/file-up-Cg6xyPGn.js","./assets/images-Dt0J4IDv.js","./assets/index-Bcvyss8n.css","./assets/index-CHINX2kF.js","./assets/search-RZ5UgBzF.js","./assets/useMutation-2PVaxdkg.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

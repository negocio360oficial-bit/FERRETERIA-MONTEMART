/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = 'b0839922a7bd'
const FILES = ["./assets/AbonoModal-B-ivCXOr.js","./assets/AbonosPage-DkseSfWA.js","./assets/ApartadosPage-CyIE7E7s.js","./assets/BitacoraPage-BBVwY5FE.js","./assets/CajasPage-D1EOtRu2.js","./assets/CarteraPage-BrczaR2N.js","./assets/CashMovementModal-CcAbcZqS.js","./assets/CatalogosPage-CxxSArbW.js","./assets/CentroReportesPage-Dp1WVxi9.js","./assets/ChecadorPage-CDvAcjBe.js","./assets/ClientesPage-BqOgodMx.js","./assets/ComprasPage-B3e_9CBG.js","./assets/ConfiguracionPage-C94RKzVK.js","./assets/CortePage-Dr5C_Xjn.js","./assets/CotizacionesPage-B91EQ9c-.js","./assets/CustomerModal-CKFGxQt1.js","./assets/CxpPage-CUaCgxcG.js","./assets/DashboardPage-6XFv_rrQ.js","./assets/DepartamentosPage-BSlT-xrz.js","./assets/DocumentoCompraPage-C2hFMybm.js","./assets/DocumentoNuevoPage-dX6s5Akn.js","./assets/DocumentosPage-BfZ622HC.js","./assets/EmpresaPage-C_AMkUBZ.js","./assets/EstadoCuentaPage-CB5YMrrw.js","./assets/EstadoProveedorPage-D-PLoATT.js","./assets/EtiquetasPage-zbD8Eqlr.js","./assets/ExistenciasPage-wIHU7Svb.js","./assets/FacturasPage-D3tB8Egj.js","./assets/FlujoPage-vq3POkFB.js","./assets/GananciasPage-bLZbO7Kr.js","./assets/ImportarPage-BC32zwsQ.js","./assets/InventarioFisicoPage-zL9-Vq6c.js","./assets/InventarioValorPage-Dmd_Lv_o.js","./assets/KardexPage-dImH4GlF.js","./assets/LotesPage-CX6-2JvZ.js","./assets/MovimientosFinPage-Ec76huOw.js","./assets/MovimientosPage-DcZs1AjY.js","./assets/OrdenesPage-jJ9Vc9l5.js","./assets/PagoProveedorModal-BjkfzJCs.js","./assets/PosPage-BfNFCS7N.js","./assets/ProductPicker-HU3ZBlfw.js","./assets/ProductoFormPage-aoFDbfSm.js","./assets/ProductosPage-BiisWDld.js","./assets/ProductosVendidosPage-C4Ne3Wle.js","./assets/PromocionesPage-D8DneRE4.js","./assets/ProveedoresPage-DwDS5wFf.js","./assets/RespaldoPage-BHydFQww.js","./assets/ResultadosPage-DBTJRWrd.js","./assets/RolesPage-CQXefiyn.js","./assets/SeriesPage-DCgUppi9.js","./assets/SinConexionPage-Cm2vm-gu.js","./assets/SucursalesPage-DWDdjnQ0.js","./assets/TipoCambio-O_w6ms0R.js","./assets/UsuariosPage-DEOKPrcO.js","./assets/VentasPage-BAQ2P8vu.js","./assets/VoidPaymentModal-Dwg-42GJ.js","./assets/api-BN-ZKDMN.js","./assets/api-Bv563q8_.js","./assets/api-BvN9DlVz.js","./assets/api-C9WAnEMy.js","./assets/api-CDhypxs3.js","./assets/api-CFTV6mW5.js","./assets/api-CKzZHhea.js","./assets/arrow-left-DRrEg6BF.js","./assets/ban-CQv-g3nu.js","./assets/charts-D7gMQPBk.js","./assets/common-CgjC5IPi.js","./assets/file-up-DpuWwhxx.js","./assets/images-BLxPwUbD.js","./assets/index-BNIED17C.css","./assets/index-BVfasEeY.js","./assets/search-oWxCpYq5.js","./assets/useMutation-BnfiKjWe.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

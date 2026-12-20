/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = 'adcf98a40654'
const FILES = ["./assets/AbonoModal-DUH4N9ya.js","./assets/AbonosPage-Ba-n9h3e.js","./assets/ApartadosPage-C1z3h-4-.js","./assets/BitacoraPage-LYRVU28h.js","./assets/CajasPage-BcqRDcBA.js","./assets/CarteraPage-o3wrGoTx.js","./assets/CashMovementModal-DzWdmi_C.js","./assets/CatalogosPage-vIfW7SIR.js","./assets/CentroReportesPage-GE_jpDqh.js","./assets/ChecadorPage-BbPLJnGw.js","./assets/ClientesPage-Cwl9DpXS.js","./assets/ComprasPage-CCBPICR6.js","./assets/ConfiguracionPage-CJARDQ1f.js","./assets/CortePage-DsQseA6O.js","./assets/CotizacionesPage-DTv4db5R.js","./assets/CustomerModal-Ch7by_sg.js","./assets/CxpPage-BX5MHdZj.js","./assets/DashboardPage-ccmRpYUM.js","./assets/DepartamentosPage-C-3reqv0.js","./assets/DocumentoCompraPage-BXIqDdj1.js","./assets/DocumentoNuevoPage-BW0i7S3O.js","./assets/DocumentosPage-CJBdgxav.js","./assets/EmpresaPage-DI6mWhh_.js","./assets/EstadoCuentaPage-DP2j1IVZ.js","./assets/EstadoProveedorPage-SK4lF-Zs.js","./assets/EtiquetasPage-9eHycAHZ.js","./assets/ExistenciasPage-CkKH5T9y.js","./assets/FacturasPage-BsS_tYZX.js","./assets/FlujoPage-D98Nua23.js","./assets/GananciasPage-BxYmtbJR.js","./assets/ImportarPage-BMy6KRe1.js","./assets/InventarioFisicoPage-oWzZArDF.js","./assets/InventarioValorPage-DacE-D5p.js","./assets/KardexPage-DPLPU7qZ.js","./assets/LotesPage-4CHmlRy8.js","./assets/MovimientosFinPage-scuey7VJ.js","./assets/MovimientosPage-BdXWIy-U.js","./assets/OrdenesPage-B9YSpFyo.js","./assets/PagoProveedorModal-CmwqxQ7A.js","./assets/PosPage-3M1bWeC9.js","./assets/ProductPicker-6IGGG8e2.js","./assets/ProductoFormPage-CHGOrP9n.js","./assets/ProductosPage-DE7V2oo6.js","./assets/ProductosVendidosPage-C7xpU6eR.js","./assets/PromocionesPage-CdufMsZL.js","./assets/ProveedoresPage-BKBaSQwq.js","./assets/RespaldoPage-DbtXp4wl.js","./assets/ResultadosPage-Cy-yc6Ph.js","./assets/RolesPage-B5zt6P7Y.js","./assets/SeriesPage-CIYa0Wno.js","./assets/SinConexionPage-KFHgRMw7.js","./assets/SucursalesPage-w8ZSInwF.js","./assets/TipoCambio-CiTiIPT8.js","./assets/UsuariosPage-DTVlyUzL.js","./assets/VentasPage-BGxUfU0g.js","./assets/VoidPaymentModal-BqEikUHR.js","./assets/api-B-Ux8LB2.js","./assets/api-BwmKTJ1m.js","./assets/api-Cmx4CB9i.js","./assets/api-D7vVJpN2.js","./assets/api-DdcjUU-l.js","./assets/api-iG-AZ-mk.js","./assets/api-wrs7Xb-X.js","./assets/arrow-left-D_A25QG9.js","./assets/ban-COJxBY_8.js","./assets/charts-I6yzCaUs.js","./assets/common-Ckdb1IkL.js","./assets/file-up-o4dFrfkT.js","./assets/images-CC3H2ywc.js","./assets/index-Bcvyss8n.css","./assets/index-D3ZmCQpD.js","./assets/search-DHZxTSK2.js","./assets/useMutation-DhlMm0qD.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

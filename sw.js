/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '419dd28071c0'
const FILES = ["./assets/AbonoModal-BF6D43vI.js","./assets/AbonosPage-nMUY4joi.js","./assets/ApartadosPage-B2vEmqWd.js","./assets/BitacoraPage-VdYXVqsC.js","./assets/CajasPage-BtURM7kt.js","./assets/CarteraPage-DVUeg3Ae.js","./assets/CashMovementModal-Da5BYR6U.js","./assets/CatalogosPage-jpLqs1zO.js","./assets/CentroReportesPage-CblQ5rC0.js","./assets/ChecadorPage-1p3oPh29.js","./assets/ClientesPage-CibFts6Z.js","./assets/ComprasPage-DFm_QjYi.js","./assets/ConfiguracionPage-CIlNI0d-.js","./assets/CortePage-BqVOCYPR.js","./assets/CotizacionesPage-DnyvBKOg.js","./assets/CustomerModal-By1zzGUy.js","./assets/CxpPage-GGvAIxGv.js","./assets/DashboardPage-BmLhCbdp.js","./assets/DepartamentosPage-B41u1Wii.js","./assets/DocumentoCompraPage-BDHxigUE.js","./assets/DocumentoNuevoPage-DlfKDHoL.js","./assets/DocumentosPage-Dtpk278i.js","./assets/EmpresaPage-U0RFyOjA.js","./assets/EstadoCuentaPage-CcTiANDI.js","./assets/EstadoProveedorPage-Cs8PgzGq.js","./assets/EtiquetasPage-DnWG0Nq9.js","./assets/ExistenciasPage-BDbVvhBC.js","./assets/FacturasPage-soJACB0K.js","./assets/FlujoPage-DVBVbncN.js","./assets/GananciasPage-DjnAvh7u.js","./assets/ImportarPage-Ck96lx2Z.js","./assets/InventarioFisicoPage-BegCblOk.js","./assets/InventarioValorPage-D6YlUW5s.js","./assets/KardexPage-8TQ-rXWY.js","./assets/LotesPage-CycvHy_W.js","./assets/MovimientosFinPage-B86uwrKt.js","./assets/MovimientosPage-C1Q1f6Uu.js","./assets/OrdenesPage-ZaPFjqfL.js","./assets/PagoProveedorModal-BGX8MyfL.js","./assets/PosPage-JZGPA3Df.js","./assets/ProductPicker-Dlpr9TLa.js","./assets/ProductoFormPage-CAupw4eh.js","./assets/ProductosPage-cU9yCySI.js","./assets/ProductosVendidosPage-DQIxiJgl.js","./assets/PromocionesPage-CSDnmbeb.js","./assets/ProveedoresPage-Bswk4k2O.js","./assets/RespaldoPage-BuYZvp-0.js","./assets/ResultadosPage-HsOy66nf.js","./assets/RolesPage-wSLu7qvx.js","./assets/SeriesPage-DznthHms.js","./assets/SinConexionPage-Bcqd1Rlb.js","./assets/SucursalesPage-CPDGMT0E.js","./assets/TipoCambio-CFVDwRTD.js","./assets/UsuariosPage-H8d4U_wk.js","./assets/VentasPage-7FMJk-vR.js","./assets/VoidPaymentModal-CrlnbAQV.js","./assets/api-5eRk5O2d.js","./assets/api-9HI4B7l9.js","./assets/api-Bvf3JVWC.js","./assets/api-C0ffMMPG.js","./assets/api-D-aKeTKz.js","./assets/api-Gm1M1pzR.js","./assets/api-lG-dw7Qu.js","./assets/arrow-left-iIqt6AOF.js","./assets/ban-DdTA18z0.js","./assets/charts-Be34eDIN.js","./assets/common-BMV0vOIg.js","./assets/file-up-CQUw6gnt.js","./assets/images-CqTJx2GD.js","./assets/index-BKsXAMsK.js","./assets/index-Bcvyss8n.css","./assets/search-CrQHWMLd.js","./assets/useMutation-C9e2LhRK.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

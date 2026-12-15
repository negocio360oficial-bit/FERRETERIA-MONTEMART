/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '3a8a8373c60a'
const FILES = ["./assets/AbonoModal-IrIUHzuq.js","./assets/AbonosPage-CE250lwx.js","./assets/ApartadosPage-B2ljT_PW.js","./assets/BitacoraPage-CZIPJw45.js","./assets/CajasPage-D5nDIGiE.js","./assets/CarteraPage-BecBBVEQ.js","./assets/CashMovementModal-DETBQEpE.js","./assets/CatalogosPage-BBiGQKUC.js","./assets/CentroReportesPage-nj-TWmHi.js","./assets/ChecadorPage-BUInbBpk.js","./assets/ClientesPage-DY68Gm0P.js","./assets/ComprasPage-CtnFpOHB.js","./assets/ConfiguracionPage-BcnTHa01.js","./assets/CortePage-GBOcEI9m.js","./assets/CotizacionesPage-CoA_E4zx.js","./assets/CustomerModal-Drfk4u0U.js","./assets/CxpPage-DQ8LVtTl.js","./assets/DashboardPage-Bw0nkllE.js","./assets/DepartamentosPage-g7Cdn91O.js","./assets/DocumentoCompraPage-Bk8KlTzh.js","./assets/DocumentoNuevoPage-D2tmg4Wb.js","./assets/DocumentosPage-Dup23cPy.js","./assets/EmpresaPage-duShtIda.js","./assets/EstadoCuentaPage-CXbcVQWB.js","./assets/EstadoProveedorPage-BIpv2COl.js","./assets/EtiquetasPage-BWdRuycg.js","./assets/ExistenciasPage-dEsxBkM5.js","./assets/FacturasPage-DJwW2F0s.js","./assets/FlujoPage-DxrSscxV.js","./assets/GananciasPage-B7z5Im8k.js","./assets/ImportarPage-DqCHwBFe.js","./assets/InventarioFisicoPage-BZcHHdjy.js","./assets/InventarioValorPage-pQwpPbOt.js","./assets/KardexPage-bivAyZxa.js","./assets/LotesPage-D5J7XCi6.js","./assets/MovimientosFinPage-Dm2Vw5PZ.js","./assets/MovimientosPage-TXy7ul9E.js","./assets/OrdenesPage-BMimE5LO.js","./assets/PagoProveedorModal-CuhQYId8.js","./assets/PosPage-CcuFrGKs.js","./assets/ProductPicker-DZO7vXIf.js","./assets/ProductoFormPage-N4AbNaCf.js","./assets/ProductosPage-hw7P7UfH.js","./assets/ProductosVendidosPage-Mk04-s10.js","./assets/PromocionesPage-Bj-wV_1x.js","./assets/ProveedoresPage-CPLOgbyi.js","./assets/RespaldoPage-DxwDbC4B.js","./assets/ResultadosPage-Dg3YkhVU.js","./assets/RolesPage-gpthSDRC.js","./assets/SeriesPage-qhexBOCq.js","./assets/SinConexionPage-DncxpVJj.js","./assets/SucursalesPage-2HwV1FUF.js","./assets/TipoCambio-Du5V4JiA.js","./assets/UsuariosPage-CPZmN_X5.js","./assets/VentasPage-CLRhLR3h.js","./assets/VoidPaymentModal-CrKsv4gT.js","./assets/api-BTN8x3oS.js","./assets/api-DQVVu9Ka.js","./assets/api-EIdsuReh.js","./assets/api-Ir4BXvDU.js","./assets/api-KM0VSVta.js","./assets/api-peyzcIPr.js","./assets/api-vB42YSAM.js","./assets/arrow-left-UrkbzNj4.js","./assets/ban-BYXdjbQX.js","./assets/charts-BHCcn0oM.js","./assets/common-D6b6IJx-.js","./assets/download-D3j7xGhx.js","./assets/file-up-CecLQQAX.js","./assets/images-BSKYm_M9.js","./assets/index-BIchPRJw.css","./assets/index-BcvAoH6b.js","./assets/search-CN2Bxi7m.js","./assets/useMutation-MA5TWIiZ.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

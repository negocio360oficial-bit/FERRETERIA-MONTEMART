/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = 'b5cc58580aba'
const FILES = ["./assets/AbonoModal-CLqbjwkl.js","./assets/AbonosPage-DuVvMFjr.js","./assets/ApartadosPage-CdiHOu_5.js","./assets/BitacoraPage-C5TPMFsq.js","./assets/CajasPage-4vn2VFlK.js","./assets/CarteraPage-CETzfpSg.js","./assets/CashMovementModal-EXxEiGAN.js","./assets/CatalogosPage-CK8m9tK8.js","./assets/CentroReportesPage-CJOfi3Dp.js","./assets/ChecadorPage-ZyBVhdkK.js","./assets/ClientesPage-DDEN2rrG.js","./assets/ComprasPage-9dk4XCso.js","./assets/ConfiguracionPage-CblW6HFO.js","./assets/CortePage-vMF2Kh09.js","./assets/CotizacionesPage-E0hR-gUz.js","./assets/CustomerModal-ClpxMBqm.js","./assets/CxpPage-Cw5tMwGB.js","./assets/DashboardPage-DJyoocaC.js","./assets/DepartamentosPage-DX9Vg_DS.js","./assets/DocumentoCompraPage-0rkuUfNS.js","./assets/DocumentoNuevoPage-C_LuWo6u.js","./assets/DocumentosPage-cRQt7GjE.js","./assets/EmpresaPage-B4Djt5rg.js","./assets/EstadoCuentaPage-Di560CC_.js","./assets/EstadoProveedorPage-DiLV_5eS.js","./assets/EtiquetasPage-BQiTiuyJ.js","./assets/ExistenciasPage-DJjuuem1.js","./assets/FacturasPage-BFBooUjD.js","./assets/FlujoPage-BxJZXuj2.js","./assets/GananciasPage-Dl4GjxFb.js","./assets/ImportarPage-CV9YgGU1.js","./assets/InventarioFisicoPage-CCdRx-K6.js","./assets/InventarioValorPage-DRMq00yO.js","./assets/KardexPage-CHJEj1AU.js","./assets/LotesPage-DYnUWTnR.js","./assets/MovimientosFinPage-C7-EDctH.js","./assets/MovimientosPage-DofBwiPW.js","./assets/OrdenesPage-MgPRZkyQ.js","./assets/PagoProveedorModal-BY2ukZWi.js","./assets/PosPage-xUjw1qIM.js","./assets/ProductPicker-Bg_tPztz.js","./assets/ProductoFormPage-C1ZcsYbE.js","./assets/ProductosPage-D-o3nDCK.js","./assets/ProductosVendidosPage-DfTH-B7N.js","./assets/PromocionesPage-DuAhSoaK.js","./assets/ProveedoresPage-BoWbiw5K.js","./assets/RespaldoPage-B_ZU5LdN.js","./assets/ResultadosPage-BWVjOqPo.js","./assets/RolesPage-N0b8hYIi.js","./assets/SeriesPage-cVEf_wdk.js","./assets/SinConexionPage-DH9BGEdA.js","./assets/SucursalesPage-9dELyTu5.js","./assets/TipoCambio-0dPuiyii.js","./assets/UsuariosPage-CDBU08_d.js","./assets/VentasPage-BVN9ljed.js","./assets/VoidPaymentModal-DFgWzhHi.js","./assets/api-B3yGBKfS.js","./assets/api-BTOcCWhP.js","./assets/api-Bh8Xulrv.js","./assets/api-D9R60naL.js","./assets/api-I5dyONUT.js","./assets/api-hY9ZP5Ci.js","./assets/api-nEii5rPx.js","./assets/arrow-left-ny8VvWmq.js","./assets/ban-TZK5WQWj.js","./assets/charts-D43_KksQ.js","./assets/common-Cyi617KJ.js","./assets/file-up-3LSIl3C6.js","./assets/images-BwHjblpQ.js","./assets/index-BNIED17C.css","./assets/index-Ba9n3L6m.js","./assets/search-VU2OESoS.js","./assets/useMutation-Chm0QMkC.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

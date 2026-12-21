/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = 'ece5da561da0'
const FILES = ["./assets/AbonoModal-CHBSbM_I.js","./assets/AbonosPage-D_yvp9kB.js","./assets/ApartadosPage-BmWqMTn5.js","./assets/BitacoraPage-CEhEXsMg.js","./assets/CajasPage-gynwT2l0.js","./assets/CarteraPage-D8G_Gf5J.js","./assets/CashMovementModal-CkWUqD8C.js","./assets/CatalogosPage-3AxukJkJ.js","./assets/CentroReportesPage-w3qUkHqZ.js","./assets/ChecadorPage-BZK56Y2Y.js","./assets/ClientesPage-CwzTMO3O.js","./assets/ComprasPage-CdyAz-q_.js","./assets/ConfiguracionPage-D0PXtfo9.js","./assets/CortePage-BY45nlmO.js","./assets/CotizacionesPage-C9kNq_HA.js","./assets/CustomerModal-Dvygkju6.js","./assets/CxpPage-3wzZB8g2.js","./assets/DashboardPage-DcefZb-n.js","./assets/DepartamentosPage-oiTRv_Xh.js","./assets/DocumentoCompraPage-HIhYOJe0.js","./assets/DocumentoNuevoPage-DftbLKRt.js","./assets/DocumentosPage-CTrpTPuE.js","./assets/EmpresaPage-BGe6PtPe.js","./assets/EstadoCuentaPage-DjoQGOlz.js","./assets/EstadoProveedorPage-fmwpZvUh.js","./assets/EtiquetasPage-CER7caYT.js","./assets/ExistenciasPage-DgS_I_hE.js","./assets/FacturasPage-DO8TTstA.js","./assets/FlujoPage-BdvBFLWj.js","./assets/GananciasPage-DoPp7ujS.js","./assets/ImportarPage-BBPFn2sZ.js","./assets/InventarioFisicoPage-xico4F6G.js","./assets/InventarioValorPage-B45BhU25.js","./assets/KardexPage-LfxaUGnx.js","./assets/LotesPage-BL31f2oW.js","./assets/MovimientosFinPage-BX4fi8nb.js","./assets/MovimientosPage-BdrXlyVI.js","./assets/OrdenesPage-DV5emrjI.js","./assets/PagoProveedorModal-Dqpu7M1v.js","./assets/PosPage-kjJBz8rB.js","./assets/ProductPicker-Bd5g2YsP.js","./assets/ProductoFormPage-BCVUGYB4.js","./assets/ProductosPage-CupWXqV3.js","./assets/ProductosVendidosPage-Bv4vdAK6.js","./assets/PromocionesPage-C7YcDAgt.js","./assets/ProveedoresPage-zO5Qm0k_.js","./assets/RespaldoPage-CuxlnZud.js","./assets/ResultadosPage-C9dBQdyf.js","./assets/RolesPage-tNX_CTAu.js","./assets/SeriesPage-DO22HxpZ.js","./assets/SinConexionPage-CyFp_bw-.js","./assets/SucursalesPage-cfIXP32o.js","./assets/TipoCambio-SZ7Knwjj.js","./assets/UsuariosPage-Db8fbjLh.js","./assets/VentasPage-CEAeQzp4.js","./assets/VoidPaymentModal-DGk7HqJj.js","./assets/api-BIk3FA9Z.js","./assets/api-BNSceK2z.js","./assets/api-CIE0b6MH.js","./assets/api-CNteUbjx.js","./assets/api-CcAilqd2.js","./assets/api-D7iBgNO8.js","./assets/api-i_MBdlvE.js","./assets/arrow-left-i292wvjM.js","./assets/ban-BvfauoBp.js","./assets/charts-BAHtsG-v.js","./assets/common-DupryP5E.js","./assets/file-up-CNVsnnjz.js","./assets/images-DrQvqcKe.js","./assets/index-Bcvyss8n.css","./assets/index-Du5yoNQA.js","./assets/search-B9IEv-ok.js","./assets/useMutation-D8nhqJfQ.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

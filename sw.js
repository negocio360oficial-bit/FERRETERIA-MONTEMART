/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '28057a67b7df'
const FILES = ["./assets/AbonoModal-BQeDT0h3.js","./assets/AbonosPage-nVyhmmxx.js","./assets/ApartadosPage-ChLJr8yU.js","./assets/BitacoraPage-F8Tx729d.js","./assets/CajasPage-Bhos2XB8.js","./assets/CarteraPage-_O7aJ2Xr.js","./assets/CashMovementModal-CZO7KlKd.js","./assets/CatalogosPage-uWxGqncH.js","./assets/CentroReportesPage-C0w8vHYY.js","./assets/ChecadorPage-rAGxU7m2.js","./assets/ClientesPage-C9juJlcG.js","./assets/ComprasPage-BgDuheBw.js","./assets/ConfiguracionPage-DDl1077i.js","./assets/CortePage-grCunxWM.js","./assets/CotizacionesPage-ISkx7udJ.js","./assets/CustomerModal-DjY72YHX.js","./assets/CxpPage-DxEgGb5J.js","./assets/DashboardPage-DFr7yjpI.js","./assets/DepartamentosPage-BeVL2bJL.js","./assets/DocumentoCompraPage-BjnTBujv.js","./assets/DocumentoNuevoPage-DdRboN_2.js","./assets/DocumentosPage-B_mQA1Do.js","./assets/EmpresaPage-BcTNcFGe.js","./assets/EstadoCuentaPage-DUTb0OCz.js","./assets/EstadoProveedorPage-B6AqLIcP.js","./assets/EtiquetasPage-DIcqD-FR.js","./assets/ExistenciasPage-C6UgM9qO.js","./assets/FacturasPage-DuoBa92I.js","./assets/FlujoPage-CTWTCnOB.js","./assets/GananciasPage-DJzge-n4.js","./assets/ImportarPage-CCqH4WDN.js","./assets/InventarioFisicoPage-C1s7UPtt.js","./assets/InventarioValorPage-tLr7tXGd.js","./assets/KardexPage-WmpHHp23.js","./assets/LotesPage-Dxahhgxw.js","./assets/MovimientosFinPage-CU_c2s_A.js","./assets/MovimientosPage-CFsjj9Wn.js","./assets/OrdenesPage-CwE0ZXRd.js","./assets/PagoProveedorModal-DA0R04_k.js","./assets/PosPage-DUMA9oDe.js","./assets/ProductPicker-BrqVX1cs.js","./assets/ProductoFormPage-B0ENkFXw.js","./assets/ProductosPage-Ch8mS4i5.js","./assets/ProductosVendidosPage-BjfTz9mf.js","./assets/PromocionesPage-anj2L04x.js","./assets/ProveedoresPage-CUzd-WAo.js","./assets/RespaldoPage-DRuYcTRX.js","./assets/ResultadosPage-DkLKZL19.js","./assets/RolesPage-CJX61o9T.js","./assets/SeriesPage-BXpAdf28.js","./assets/SinConexionPage-1jZ5F7cl.js","./assets/SucursalesPage-DS22H3Si.js","./assets/TipoCambio-BU5pgaE6.js","./assets/UsuariosPage-DyAsvb8k.js","./assets/VentasPage-9ZtEHmW9.js","./assets/VoidPaymentModal-DSo68MXz.js","./assets/api-BYzgTtQI.js","./assets/api-CZ_hOAn_.js","./assets/api-Cb2Uxbk_.js","./assets/api-CgOVfiNl.js","./assets/api-DeTmt4dw.js","./assets/api-Dwyj6lG9.js","./assets/api-a3qnrpOw.js","./assets/arrow-left-Ba_Gjt_E.js","./assets/ban-BKEQ81DG.js","./assets/charts-De6xeIqg.js","./assets/common-BsGCT0zn.js","./assets/file-up-DiqvuMok.js","./assets/images-Wa1Ita9v.js","./assets/index-Bcvyss8n.css","./assets/index-MA8ylOkU.js","./assets/search-Cidun28R.js","./assets/useMutation-2rh3J7gj.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

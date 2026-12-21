/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = 'b434277d8a97'
const FILES = ["./assets/AbonoModal-E7t7nG9E.js","./assets/AbonosPage-BeTFAELi.js","./assets/ApartadosPage-DyQDzPz7.js","./assets/AvisosSync-BkIyWxqN.js","./assets/BitacoraPage-2xQueMFL.js","./assets/CajasPage-CSij6qEa.js","./assets/CarteraPage-BoMA9PpY.js","./assets/CashMovementModal-cQ4khlcW.js","./assets/CatalogosPage-uQS6PO0N.js","./assets/CentroReportesPage-DFZUWvKH.js","./assets/ChecadorPage-Dczbc476.js","./assets/ClientesPage-D6Jf--Ut.js","./assets/ComprasPage-CjyVeNB3.js","./assets/ConfiguracionPage-B9mzfoq9.js","./assets/CortePage-DumlrKYh.js","./assets/CotizacionesPage-Boz9W4Kz.js","./assets/CustomerModal-BpnP8EI6.js","./assets/CxpPage-DCECkS-9.js","./assets/DashboardPage-BnZq0wk8.js","./assets/DepartamentosPage-CNLL9sUw.js","./assets/DocumentoCompraPage-DOYEjUVk.js","./assets/DocumentoNuevoPage-Cw_xvCBe.js","./assets/DocumentosPage-CHrLE8K6.js","./assets/EmpresaPage-CkNnA57E.js","./assets/EstadoCuentaPage-BkvBtdtg.js","./assets/EstadoProveedorPage-CZKg3gCD.js","./assets/EtiquetasPage-BrPhWNkG.js","./assets/ExistenciasPage-CjvtS5hG.js","./assets/FacturasPage-DGI2QX_a.js","./assets/FlujoPage-CK8uucqL.js","./assets/GananciasPage-qaPKCyoq.js","./assets/ImportarPage-Cja-0-lu.js","./assets/InventarioFisicoPage-BdE-0gTp.js","./assets/InventarioValorPage-QAUnuN45.js","./assets/KardexPage-CTTRzMUx.js","./assets/LotesPage-Ckg5X5QR.js","./assets/MovimientosFinPage-Dd0o3nrz.js","./assets/MovimientosPage-BM7GHD7O.js","./assets/OrdenesPage-DcBB25_X.js","./assets/PagoProveedorModal-CkWvccJg.js","./assets/PosPage-Bp-4NmR5.js","./assets/ProductPicker-Cwaw66-9.js","./assets/ProductoFormPage-BmVz0bmP.js","./assets/ProductosPage-C1oaE1xL.js","./assets/ProductosVendidosPage-B_fb27kI.js","./assets/PromocionesPage-CZ3AB6sh.js","./assets/ProveedoresPage-C-0wROlJ.js","./assets/RespaldoPage-DAWGY680.js","./assets/ResultadosPage-CxKnxoxV.js","./assets/RolesPage-DIZC87kk.js","./assets/SeriesPage-B40JvDnQ.js","./assets/SinConexionPage-C5RBs_ss.js","./assets/SucursalesPage-8lqLwdme.js","./assets/TipoCambio-BIGpozUF.js","./assets/UsuariosPage-CWbE6I2B.js","./assets/VentasPage-CMxXExkT.js","./assets/VoidPaymentModal-jwTP1Gz7.js","./assets/api-BbDjlp1d.js","./assets/api-BcytL96K.js","./assets/api-C3nxiSLs.js","./assets/api-CYEaiW2X.js","./assets/api-CzgLg5-3.js","./assets/api-DHRsVu3-.js","./assets/api-DLoqP--i.js","./assets/arrow-left-0NVe20NY.js","./assets/ban-0j-OlkiC.js","./assets/charts-Tp9nRaxf.js","./assets/common-SPiqB9Hj.js","./assets/file-up-Bz5j5YVR.js","./assets/images-BfDzHxTX.js","./assets/index-CAIiYQbF.js","./assets/index-DEysAOcZ.css","./assets/search-DzCxFrQi.js","./assets/useMutation-BTvdUYhH.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

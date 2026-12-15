/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '192550d2248c'
const FILES = ["./assets/AbonoModal-Cuimas3d.js","./assets/AbonosPage-C2u_4742.js","./assets/ApartadosPage-BGTVQGRN.js","./assets/BitacoraPage-C6C7hazl.js","./assets/CajasPage-2tfKJ991.js","./assets/CarteraPage-nReAxwed.js","./assets/CashMovementModal-BkLdKfx3.js","./assets/CatalogosPage-C35r677g.js","./assets/CentroReportesPage-CWFrXhzJ.js","./assets/ChecadorPage-jztZNQ8M.js","./assets/ClientesPage-C83DSIJw.js","./assets/ComprasPage-DbcdexF7.js","./assets/ConfiguracionPage-DX7s8FjD.js","./assets/CortePage-C486ThGY.js","./assets/CotizacionesPage-Btmi1fmZ.js","./assets/CustomerModal-BA57Vp4k.js","./assets/CxpPage-Cqtz6aUs.js","./assets/DashboardPage-B2WvlgGW.js","./assets/DepartamentosPage-AzumRuib.js","./assets/DocumentoCompraPage-Da3q4pic.js","./assets/DocumentoNuevoPage-CfDvGhnY.js","./assets/DocumentosPage-DZSfPUxM.js","./assets/EmpresaPage-aBB_mksi.js","./assets/EstadoCuentaPage-pmvPQkse.js","./assets/EstadoProveedorPage-BxruuASl.js","./assets/EtiquetasPage-DAHnPXC1.js","./assets/ExistenciasPage-Xx1Wf9o8.js","./assets/FacturasPage-D_3K8Bqx.js","./assets/FlujoPage-BwxgXGwa.js","./assets/GananciasPage-BUtbrqis.js","./assets/ImportarPage-dnq-8gt1.js","./assets/InventarioFisicoPage-DURc-lLn.js","./assets/InventarioValorPage-B_bMjRHv.js","./assets/KardexPage-D65FesvX.js","./assets/LotesPage-xC_3KPJK.js","./assets/MovimientosFinPage-DUmhJ2XW.js","./assets/MovimientosPage-PdbVm2GR.js","./assets/OrdenesPage-DHzm-47l.js","./assets/PagoProveedorModal-BnaUYwTH.js","./assets/PosPage-C56_fj5S.js","./assets/ProductPicker-ByZ8Ci0u.js","./assets/ProductoFormPage-CJcfKuD2.js","./assets/ProductosPage-PtMHD9_k.js","./assets/ProductosVendidosPage-BPiQ3hUi.js","./assets/PromocionesPage-vMWJniFO.js","./assets/ProveedoresPage-DGUkvS6_.js","./assets/RespaldoPage-BA2w-Q3u.js","./assets/ResultadosPage-Dip1oVXp.js","./assets/RolesPage-BfcOyAQP.js","./assets/SeriesPage-B5nfHciO.js","./assets/SinConexionPage-BTCh7l98.js","./assets/SucursalesPage-DAKIIFBu.js","./assets/TipoCambio-BcrGYIUL.js","./assets/UsuariosPage-DRuOZCEX.js","./assets/VentasPage-DA0ICz7r.js","./assets/VoidPaymentModal-BeZDr9nP.js","./assets/api-BB--t02D.js","./assets/api-BBk7FLcm.js","./assets/api-Bs3uU_6H.js","./assets/api-C-Cmg9DK.js","./assets/api-CeQC1noA.js","./assets/api-DW9iU5xU.js","./assets/api-oEXs4KaV.js","./assets/arrow-left-BvqLoPBS.js","./assets/ban-z1lJx9k5.js","./assets/charts-Brse5ebZ.js","./assets/common-1Sef4Gi3.js","./assets/file-up-Bj-Zn6V0.js","./assets/images-CfmXfzMq.js","./assets/index-BNIED17C.css","./assets/index-DytA6rDe.js","./assets/search-CHTs43DH.js","./assets/useMutation-CgUhOJui.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

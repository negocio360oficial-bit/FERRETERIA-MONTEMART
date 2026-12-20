/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '64e525547bd3'
const FILES = ["./assets/AbonoModal-LvxwguaU.js","./assets/AbonosPage-OdTzE3qV.js","./assets/ApartadosPage-CLFarH9E.js","./assets/BitacoraPage-XccRgd7m.js","./assets/CajasPage-BzHGTqVC.js","./assets/CarteraPage-C6Cet-bA.js","./assets/CashMovementModal-gIuc__No.js","./assets/CatalogosPage-V9cHzWcZ.js","./assets/CentroReportesPage-VpKs_ne3.js","./assets/ChecadorPage-D-4eDsxR.js","./assets/ClientesPage-C8R5olKK.js","./assets/ComprasPage-Dj5DIGmC.js","./assets/ConfiguracionPage-Dm7T2xe4.js","./assets/CortePage-BQUZZ9BP.js","./assets/CotizacionesPage-DqSMqXdx.js","./assets/CustomerModal-CskPANQP.js","./assets/CxpPage-CEiIgoLq.js","./assets/DashboardPage-DoI1N0K6.js","./assets/DepartamentosPage-CmVvioLu.js","./assets/DocumentoCompraPage-CmpRm0z3.js","./assets/DocumentoNuevoPage-C2KCPd1c.js","./assets/DocumentosPage-snubN89I.js","./assets/EmpresaPage-DwLDQe1U.js","./assets/EstadoCuentaPage-B_tTvH_a.js","./assets/EstadoProveedorPage-DZ4U7tjz.js","./assets/EtiquetasPage-BQU6I-vY.js","./assets/ExistenciasPage-p8bN_2Pc.js","./assets/FacturasPage-Dr_fF_Qy.js","./assets/FlujoPage-B_nHuHjC.js","./assets/GananciasPage-DJSOiMIq.js","./assets/ImportarPage-DfQE4AQq.js","./assets/InventarioFisicoPage-dYP-pGw3.js","./assets/InventarioValorPage-BDTK3WKK.js","./assets/KardexPage-BsDMLMle.js","./assets/LotesPage-C0FQbw3o.js","./assets/MovimientosFinPage-DFmtnPlp.js","./assets/MovimientosPage-DVbTlI6a.js","./assets/OrdenesPage-DzIOjHRC.js","./assets/PagoProveedorModal-B51s8wqO.js","./assets/PosPage-CKpzDKiL.js","./assets/ProductPicker-BdTvWG37.js","./assets/ProductoFormPage-CYY_iD9K.js","./assets/ProductosPage-mZtmk2c9.js","./assets/ProductosVendidosPage-B05MLlpe.js","./assets/PromocionesPage-DvGr9sO7.js","./assets/ProveedoresPage-DdCWscDM.js","./assets/RespaldoPage-D7_kMcEM.js","./assets/ResultadosPage-CP3OsfGO.js","./assets/RolesPage-BlRvY7Qp.js","./assets/SeriesPage-48Xb4IZf.js","./assets/SinConexionPage-CZnOqxpc.js","./assets/SucursalesPage-CWatq5uv.js","./assets/TipoCambio-SLicdOVg.js","./assets/UsuariosPage-BdTnnmUp.js","./assets/VentasPage-CJaKhBXg.js","./assets/VoidPaymentModal-DToqASLp.js","./assets/api-BEncpyfw.js","./assets/api-BIFAfpB5.js","./assets/api-BqE7hYU2.js","./assets/api-CFOpeSNP.js","./assets/api-CKydpqLs.js","./assets/api-Cea2eOtS.js","./assets/api-DopDt1RU.js","./assets/arrow-left-CsWp4pRP.js","./assets/ban-DqoW_3sk.js","./assets/charts-DO2tORF_.js","./assets/common-hO7aCIQ8.js","./assets/file-up-DHBICIQf.js","./assets/images-BDl3dnpX.js","./assets/index-Bcvyss8n.css","./assets/index-D58fgeuP.js","./assets/search-DC9HnZeq.js","./assets/useMutation-BJ67_O1V.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

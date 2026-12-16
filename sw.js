/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '56b9c4e75174'
const FILES = ["./assets/AbonoModal-CLr0lAoX.js","./assets/AbonosPage-63qEPACh.js","./assets/ApartadosPage-DWnuKz_n.js","./assets/BitacoraPage-w-jJk02K.js","./assets/CajasPage-BfDXNoQI.js","./assets/CarteraPage-CQyGe-Yy.js","./assets/CashMovementModal-BYcZuJHA.js","./assets/CatalogosPage-BRFLc_uk.js","./assets/CentroReportesPage-DRIfbi72.js","./assets/ChecadorPage-y2INevp0.js","./assets/ClientesPage-DXTSD5sz.js","./assets/ComprasPage-ak46RSbx.js","./assets/ConfiguracionPage-YoQmTLaJ.js","./assets/CortePage-CSYva-ql.js","./assets/CotizacionesPage-AvGLNZjL.js","./assets/CustomerModal-qWl5-zHI.js","./assets/CxpPage-FLtEeTFO.js","./assets/DashboardPage-VgBwikdS.js","./assets/DepartamentosPage-t3QW7qVH.js","./assets/DocumentoCompraPage-CvZ-OOpJ.js","./assets/DocumentoNuevoPage-DRWnQCAM.js","./assets/DocumentosPage-ClroDYwx.js","./assets/EmpresaPage-CzdTiW38.js","./assets/EstadoCuentaPage-BCU9pKg1.js","./assets/EstadoProveedorPage-IaugtM-Q.js","./assets/EtiquetasPage-BIR7Szd_.js","./assets/ExistenciasPage-DRqFcqcw.js","./assets/FacturasPage-BvugDzG-.js","./assets/FlujoPage-CCliGKyM.js","./assets/GananciasPage-D1IRcG2A.js","./assets/ImportarPage-28QTI0I_.js","./assets/InventarioFisicoPage-Dz1EYVJH.js","./assets/InventarioValorPage-CCzAXYmc.js","./assets/KardexPage-B663T_FW.js","./assets/LotesPage-C73yWChJ.js","./assets/MovimientosFinPage-B_vSIRAZ.js","./assets/MovimientosPage-BIFPGOvQ.js","./assets/OrdenesPage-C9U4bniN.js","./assets/PagoProveedorModal-Brz5wcKr.js","./assets/PosPage-Cfia135B.js","./assets/ProductPicker-8nlctf1Y.js","./assets/ProductoFormPage-B4L6rwi2.js","./assets/ProductosPage-CabAj3WD.js","./assets/ProductosVendidosPage-BfjoPH2U.js","./assets/PromocionesPage-B-OwZKYE.js","./assets/ProveedoresPage-yQqhuX-b.js","./assets/RespaldoPage--6CC0ZDT.js","./assets/ResultadosPage-m6JEihR2.js","./assets/RolesPage-D7CUJ3EB.js","./assets/SeriesPage-jX6609By.js","./assets/SinConexionPage-DgzLf-Mo.js","./assets/SucursalesPage-YwFvmuMo.js","./assets/TipoCambio-BuTWvYZq.js","./assets/UsuariosPage-oIewoDwo.js","./assets/VentasPage-ko_bQFfx.js","./assets/VoidPaymentModal-ILUWW4M3.js","./assets/api-B2shD06v.js","./assets/api-BtTdU1dH.js","./assets/api-C6YMD59C.js","./assets/api-CIr8EWD1.js","./assets/api-CoYCzwUb.js","./assets/api-DokZRKml.js","./assets/api-kRI1DOr7.js","./assets/arrow-left-4LOumolz.js","./assets/ban-DmoMx_jT.js","./assets/charts-B-HRaR4b.js","./assets/common-CjSoe63I.js","./assets/file-up-DD0eTeBJ.js","./assets/images-D-7Iu_zG.js","./assets/index-BLBYpFwD.js","./assets/index-BNIED17C.css","./assets/search-KovREzhb.js","./assets/useMutation-CfrykdTW.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

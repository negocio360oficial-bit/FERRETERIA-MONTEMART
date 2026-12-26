/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '90659ee91540'
const FILES = ["./assets/AbonoModal-BnOB-yZu.js","./assets/AbonosPage-xep7pKUM.js","./assets/ApartadosPage-DlptKab-.js","./assets/AvisosSync-D3O5uLlB.js","./assets/BitacoraPage-DIFkcnBP.js","./assets/CajasPage-BvnLNPD_.js","./assets/CarteraPage-Bj-Annes.js","./assets/CashMovementModal-nHdNlufe.js","./assets/CatalogosPage-Dxpo7lMa.js","./assets/CentroReportesPage-BWl4B1Yu.js","./assets/ChecadorPage-CtMc_nZV.js","./assets/ClientesPage-Djp03JZL.js","./assets/ComprasPage-8Y6oNQur.js","./assets/ConfiguracionPage-BwwX9x1i.js","./assets/CortePage-DMtujKLo.js","./assets/CotizacionesPage-BJqvv1_9.js","./assets/CustomerModal-iUkRZ-b_.js","./assets/CxpPage-DicdCVDz.js","./assets/DashboardPage-pNY9AOZ0.js","./assets/DepartamentosPage-B5AEathD.js","./assets/DocumentoCompraPage-Dnl-ZWbd.js","./assets/DocumentoNuevoPage-HyxoC0DX.js","./assets/DocumentosPage-C0RyhU2q.js","./assets/EmpresaPage-DHwMDFHu.js","./assets/EstadoCuentaPage-SAWVtmMZ.js","./assets/EstadoProveedorPage-3vL88BzO.js","./assets/EtiquetasPage-DcgQnFYe.js","./assets/ExistenciasPage-Bf0e0YMj.js","./assets/FacturasPage-B2bvp_nd.js","./assets/FlujoPage-BNXsPWIJ.js","./assets/GananciasPage-ChIhb9fe.js","./assets/ImportarPage-90lAbzAA.js","./assets/InventarioFisicoPage-DnZAKXKd.js","./assets/InventarioValorPage-Bwb0OHPD.js","./assets/KardexPage-C21dyz-B.js","./assets/LotesPage-D_jTJPTB.js","./assets/MovimientosFinPage-DlMgTuDF.js","./assets/MovimientosPage-DS8nMfi4.js","./assets/OrdenesPage--Wb03fhz.js","./assets/PagoProveedorModal-B9g1Um9t.js","./assets/PosPage-BCx30jrl.js","./assets/ProductPicker-B42xuvBj.js","./assets/ProductoFormPage-DTUweQ0N.js","./assets/ProductosPage-C9-9ekXt.js","./assets/ProductosVendidosPage-BhzyHlpj.js","./assets/PromocionesPage-DBpjDo5p.js","./assets/ProveedoresPage-DfDnr7r9.js","./assets/RespaldoPage-BUn9F3ip.js","./assets/ResultadosPage-DVZdZ_UZ.js","./assets/RolesPage-B-mfCYgW.js","./assets/SeriesPage-892OxTjE.js","./assets/SinConexionPage-QwFgkFvO.js","./assets/SucursalesPage-De5dxEou.js","./assets/TipoCambio-BEJDXMz1.js","./assets/UsuariosPage-BurGkhOV.js","./assets/VentasPage-DdY9o8GG.js","./assets/VoidPaymentModal-DhuZDP4j.js","./assets/api-Bn9fYFDS.js","./assets/api-CcZR5M08.js","./assets/api-DSTGmx9E.js","./assets/api-DTQzZu3C.js","./assets/api-Da7JcuBx.js","./assets/api-J4szUlxr.js","./assets/api-PLidyU8H.js","./assets/arrow-left-90uZ695m.js","./assets/ban-DmiuYwvt.js","./assets/charts-DqoLu2Yh.js","./assets/common-B5w-2e6z.js","./assets/file-up-1W-6XnL8.js","./assets/images-B5H4dYUt.js","./assets/index-B2eM6Pfp.js","./assets/index-B8k6YxfH.css","./assets/search-ssNUzsAx.js","./assets/useMutation-DWOomZmK.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '3b711186b477'
const FILES = ["./assets/AbonoModal-BubWad3l.js","./assets/AbonosPage-B9RVhyLG.js","./assets/ApartadosPage-CJHj7StA.js","./assets/BitacoraPage-iLMC8qwJ.js","./assets/CajasPage-BZplGkg-.js","./assets/CarteraPage-CwO57rjZ.js","./assets/CashMovementModal-CvpBGHNO.js","./assets/CatalogosPage-GirtLhdD.js","./assets/CentroReportesPage-OCik01Lt.js","./assets/ChecadorPage-D20EmRTu.js","./assets/ClientesPage-DRyg_Zk2.js","./assets/ComprasPage-Wc19723C.js","./assets/ConfiguracionPage-C099Xhml.js","./assets/CortePage-CanDR_To.js","./assets/CotizacionesPage-BMcVJz1u.js","./assets/CustomerModal-QCvlLIhd.js","./assets/CxpPage-25YyZNQ8.js","./assets/DashboardPage-Bhj1DDdA.js","./assets/DepartamentosPage-BdL2iOsc.js","./assets/DocumentoCompraPage-DTTED5Jo.js","./assets/DocumentoNuevoPage-RT_Q2bCa.js","./assets/DocumentosPage-DOriOHSt.js","./assets/EmpresaPage-DMJh81gT.js","./assets/EstadoCuentaPage-Df7zkZRN.js","./assets/EstadoProveedorPage-BoGEHWdj.js","./assets/EtiquetasPage-DkmjYQVR.js","./assets/ExistenciasPage-Q1g4qNAa.js","./assets/FacturasPage-C-nR3LW7.js","./assets/FlujoPage-B2DQWyDC.js","./assets/GananciasPage-Q6uUUFqM.js","./assets/ImportarPage-DVBy-Qu4.js","./assets/InventarioFisicoPage-Cf8drl_a.js","./assets/InventarioValorPage-D8y5IAzi.js","./assets/KardexPage-CzhATi3V.js","./assets/LotesPage-TG1Olb2C.js","./assets/MovimientosFinPage-C22afmzi.js","./assets/MovimientosPage-CnRAvj6L.js","./assets/OrdenesPage-CAOJLmMD.js","./assets/PagoProveedorModal-B6njmcK9.js","./assets/PosPage-CKSKDlAz.js","./assets/ProductPicker-CoFWzGOX.js","./assets/ProductoFormPage-B3NquDh2.js","./assets/ProductosPage-DNeuyhah.js","./assets/ProductosVendidosPage-DELeB1TV.js","./assets/PromocionesPage-CIecg4o9.js","./assets/ProveedoresPage-AskD1ota.js","./assets/RespaldoPage-Bo5WY7Y2.js","./assets/ResultadosPage-D23R_ca2.js","./assets/RolesPage-MUt_7v9Y.js","./assets/SeriesPage-SZZ-Qhgg.js","./assets/SinConexionPage-BbfdcsK6.js","./assets/SucursalesPage-DfckCPRc.js","./assets/TipoCambio-Bz34Fx58.js","./assets/UsuariosPage-DnCEw3wo.js","./assets/VentasPage-5xi1zPR0.js","./assets/VoidPaymentModal-CeHW9W1j.js","./assets/api-BckoE6m7.js","./assets/api-BlzSJjTI.js","./assets/api-CJY2iiEh.js","./assets/api-CvGegUwx.js","./assets/api-Dq2u4QrK.js","./assets/api-Dv0cZhRe.js","./assets/api-c3GrsU4o.js","./assets/arrow-left-CMBO1Y_P.js","./assets/ban-DWIh4st2.js","./assets/charts-DekNnQ6H.js","./assets/common-D0z1dHdo.js","./assets/file-up-DjRBRsfj.js","./assets/images-sS7FI5xL.js","./assets/index-BOcaktT8.css","./assets/index-CMob20vG.js","./assets/search-DD7cuKw0.js","./assets/useMutation-CVDDIOlT.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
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

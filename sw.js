/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '36ac9c437aef'
const FILES = ["./assets/00_base_local-HelRzpjF.js","./assets/10_local-GJ2_ItqX.js","./assets/AbonoModal-acyBx8nd.js","./assets/AbonosPage-Nqr-NPQM.js","./assets/ApartadosPage-CZotxxgY.js","./assets/AvisosSync-DL2gqwfV.js","./assets/BitacoraPage-rJs8J-rc.js","./assets/CajasPage-Cb9bPxxr.js","./assets/CarteraPage-CZsiZOKP.js","./assets/CashMovementModal-DhqBck-T.js","./assets/CatalogosPage-D7Nrw7fB.js","./assets/CentroReportesPage-d-eTpMbF.js","./assets/ChecadorPage-Dwvbv6n5.js","./assets/ClientesPage-C0ZzzQsM.js","./assets/ComprasPage-DctJw1nx.js","./assets/ConfiguracionPage-w9ONOoKM.js","./assets/CortePage-HUQxY6Ik.js","./assets/CotizacionesPage-BLbv4ck3.js","./assets/CustomerModal-mbzP4pjQ.js","./assets/CxpPage-BkHn8B_C.js","./assets/DashboardPage-DZQ6CO1m.js","./assets/DepartamentosPage-W82CK9bw.js","./assets/DocumentoCompraPage-WUYxba5p.js","./assets/DocumentoNuevoPage-U7cj5oew.js","./assets/DocumentosPage-COXqohdT.js","./assets/EmpresaPage-D1lTfUVq.js","./assets/EstadoCuentaPage--BH9LJZB.js","./assets/EstadoProveedorPage-DQisOVmU.js","./assets/EtiquetasPage-Dqg4n-2u.js","./assets/ExistenciasPage-Dvo2pDfG.js","./assets/FacturasPage-apSupxD3.js","./assets/FlujoPage-CFyiUqGT.js","./assets/GananciasPage-D9Nbz5hi.js","./assets/ImportarPage-Ch8YElKo.js","./assets/InventarioFisicoPage-C_cs1JsX.js","./assets/InventarioValorPage-qSxreyfA.js","./assets/KardexPage-BQVJ-TZQ.js","./assets/LotesPage-QHEcBVXc.js","./assets/MovimientosFinPage-biZxRDLh.js","./assets/MovimientosPage-DUG8QRm8.js","./assets/OrdenesPage-DOIna8OL.js","./assets/PagoProveedorModal-B0-mML5R.js","./assets/PosPage-Bkx5rixU.js","./assets/ProductPicker-D21EASF7.js","./assets/ProductoFormPage-DblxbW2D.js","./assets/ProductosPage-C__VMs_7.js","./assets/ProductosVendidosPage-LnLla5uv.js","./assets/PromocionesPage-L3UNhitp.js","./assets/ProveedoresPage-Dxk1CvQs.js","./assets/RespaldoPage-DuRSI-60.js","./assets/ResultadosPage-CyolY4cv.js","./assets/RolesPage-COSjnFbM.js","./assets/SeriesPage-B4daizna.js","./assets/SinConexionPage-DAhMxhZz.js","./assets/SucursalesPage-BiYNLaFv.js","./assets/TipoCambio-BQ27pugD.js","./assets/UsuariosPage-Cjqmlq22.js","./assets/VentasPage-C9y_bQYr.js","./assets/VoidPaymentModal-CdYyGtPU.js","./assets/__vite-browser-external-BnZG7V6q.js","./assets/__vite-browser-external-D9nP-7OZ.js","./assets/api-BXNBgN0f.js","./assets/api-Bez0z5D_.js","./assets/api-Bqs8AXcB.js","./assets/api-CwDdzV1b.js","./assets/api-DLn5RTBD.js","./assets/api-Dt_r_Xjk.js","./assets/api-IoNN2i88.js","./assets/arrow-left-CX7pq9Km.js","./assets/ban-Ck-fxiq-.js","./assets/charts-CTzk_i0t.js","./assets/common-Bx5tf4__.js","./assets/file-up-LDCdrbRR.js","./assets/images-C_Q1gj7N.js","./assets/index-BSIwe1Ql.css","./assets/index-Dr-OdnhE.js","./assets/memfs2opfs-J2SaV6Mi.js","./assets/nodefs-C1vI1P0t.js","./assets/opfs-ahp-DhJz0fbw.js","./assets/search-BgHYbcST.js","./assets/useMutation-CGQbgcIB.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
const CACHE = 'montemart-' + VERSION
// Copia local (base de datos dentro del programa): solo en las computadoras que la activaron.
// Se guarda aparte y se conserva entre versiones (los nombres cambian solo si cambia el archivo).
const COPIA = ["./assets/20261207000001_fundamentos-JS9K80CK.js","./assets/20261208000001_productos_inventario-DXh8Es5N.js","./assets/20261209000001_pos_caja-DdedpB3y.js","./assets/20261210000001_bloqueo_sistema-CfZQq3DI.js","./assets/20261211000001_credito_abonos-CbSIeobi.js","./assets/20261212000001_compras-_zmkAgLx.js","./assets/20261213000001_apartados-adGjrHoo.js","./assets/20261214000001_finanzas-EpRGnWOr.js","./assets/20261215000001_promociones-BkqBMno3.js","./assets/20261216000001_reportes-dpQez_Iw.js","./assets/20261217000001_rendimiento-CjGI_j03.js","./assets/20261218000001_moneda_iva_credito-BZLja2Zn.js","./assets/20261219000001_usuarios_sin_correo-BJkqAzqM.js","./assets/20261220000001_ventas_sin_conexion-DYiTDmdV.js","./assets/20261221000001_servidor_local_vinculo-GWZDl3tL.js","./assets/20261222000001_servidor_local_sync-Dn-FiZOH.js","./assets/20261223000001_servidor_local_recuperacion-3fBl3z0I.js","./assets/20261224000001_servidor_local_imagenes-FIhdDMxH.js","./assets/20261225000001_servidor_local_direcciones-DP5CDS4E.js","./assets/20261226000001_servidor_local_vinculo_automatico-DzUduRhh.js","./assets/20261227000001_sync_saldos_por_movimientos-C5yAa5KW.js","./assets/20261228000001_sync_varias_computadoras-7D2kQLXh.js","./assets/20261229000001_sync_codigos_repetidos_y_avisos-2zPi6YYt.js","./assets/20261230000001_sync_programa_sin_claves-sqaI1Ep5.js","./assets/initdb-ClfUoPcB.wasm","./assets/pgcrypto.tar-3xBLYmQr.gz","./assets/pglite-B_GYKitX.wasm","./assets/pglite-CxES49tc.data","./assets/worker-CFsoxu9L.js","./assets/worker-DYWY7zOH.js"]
const CACHE_COPIA = 'montemart-copia-archivos'
const MARCA_COPIA = './__copia_activa__'

async function guardarCopia() {
  const c = await caches.open(CACHE_COPIA)
  for (const f of COPIA) if (!(await c.match(f))) await c.add(f)
  // Lo de versiones anteriores ya no se usa.
  const vigentes = new Set(COPIA.map((f) => new URL(f, self.location.href).href).concat(new URL(MARCA_COPIA, self.location.href).href))
  for (const r of await c.keys()) if (!vigentes.has(r.url)) await c.delete(r)
}
const copiaActiva = async () => !!(await (await caches.open(CACHE_COPIA)).match(MARCA_COPIA))

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await (await caches.open(CACHE)).addAll(FILES)
    if (await copiaActiva()) await guardarCopia()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('montemart-') && k !== CACHE && k !== CACHE_COPIA) await caches.delete(k)
    await self.clients.claim()
  })())
})

// La aplicación pide aplicar la actualización cuando el usuario lo acepta.
self.addEventListener('message', (event) => {
  if (event.data === 'APLICAR_ACTUALIZACION') self.skipWaiting()
  // La app avisa que esta computadora trabaja sin internet: se guardan los archivos de la copia.
  if (event.data === 'GUARDAR_COPIA_LOCAL') {
    event.waitUntil((async () => {
      await (await caches.open(CACHE_COPIA)).put(MARCA_COPIA, new Response('1'))
      await guardarCopia()
    })())
  }
})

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
  // Archivos del sistema: la copia guardada; si no está, internet (y se guarda si es de la copia local).
  event.respondWith((async () => {
    const hit = await caches.match(req)
    if (hit) return hit
    const res = await fetch(req)
    if (res.ok && COPIA.some((f) => new URL(f, self.location.href).href === url.href) && await copiaActiva()) {
      const c = await caches.open(CACHE_COPIA)
      await c.put(req, res.clone())
    }
    return res
  })())
})

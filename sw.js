/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '9969bec2e11b'
const FILES = ["./assets/00_base_local-HelRzpjF.js","./assets/10_local-GJ2_ItqX.js","./assets/AbonoModal-DqrtqaZA.js","./assets/AbonosPage-Dzh_uJrH.js","./assets/ApartadosPage-36_x8Yxt.js","./assets/AvisosSync-9f1b0oMl.js","./assets/BitacoraPage-oCXNHtip.js","./assets/CajasPage-CSTHIFfF.js","./assets/CarteraPage-BlPkqdLY.js","./assets/CashMovementModal-CJZDJxUK.js","./assets/CatalogosPage-D3HorcAX.js","./assets/CentroReportesPage-DPuBV2hN.js","./assets/ChecadorPage-CetVi_yb.js","./assets/ClientesPage-DaMtWFmM.js","./assets/ComprasPage-D35QoaQM.js","./assets/ConfiguracionPage-BZuopxeD.js","./assets/CortePage-D1G8OdHX.js","./assets/CotizacionesPage-BrvPOsCL.js","./assets/CustomerModal-pHXg3tgo.js","./assets/CxpPage-Dbkiz4cz.js","./assets/DashboardPage-mv0RwnSc.js","./assets/DepartamentosPage-DsjUCOk4.js","./assets/DocumentoCompraPage-C8XaC9_6.js","./assets/DocumentoNuevoPage-CmRtqFeM.js","./assets/DocumentosPage-ByCDWVtm.js","./assets/EmpresaPage-Bwkc-jYE.js","./assets/EstadoCuentaPage-CaWDVlBG.js","./assets/EstadoProveedorPage-C4CXYqm9.js","./assets/EtiquetasPage--OV0gxg1.js","./assets/ExistenciasPage-5Z5sCa6-.js","./assets/FacturasPage-BJRx9PLY.js","./assets/FlujoPage-FDfWdeex.js","./assets/GananciasPage-BRxX3pkw.js","./assets/ImportarPage-D7KvuIky.js","./assets/InventarioFisicoPage-B9He4YM_.js","./assets/InventarioValorPage-D2t0CqE9.js","./assets/KardexPage-Co2B5d3p.js","./assets/LotesPage-CvoHHsKG.js","./assets/MovimientosFinPage-BYss3FOb.js","./assets/MovimientosPage-Cdy7p7xO.js","./assets/OrdenesPage-U24r_eqY.js","./assets/PagoProveedorModal-CR6XdmEQ.js","./assets/PosPage-DNhAlKla.js","./assets/ProductPicker-BT6en7GP.js","./assets/ProductoFormPage-CtiGxhO7.js","./assets/ProductosPage-Bo91jLqj.js","./assets/ProductosVendidosPage-Dt-O-H43.js","./assets/PromocionesPage-D9rF-GGS.js","./assets/ProveedoresPage-Crk66fc0.js","./assets/RespaldoPage-DjR-k1KQ.js","./assets/ResultadosPage-2tY2OEYm.js","./assets/RolesPage-wIm2QniC.js","./assets/SeriesPage-B58_mPbf.js","./assets/SinConexionPage-BePoVSHk.js","./assets/SucursalesPage-Sorb3ULo.js","./assets/TipoCambio-DDYj882N.js","./assets/UsuariosPage-DPxEBr7P.js","./assets/VentasPage-D93yQFRe.js","./assets/VoidPaymentModal-x3qt-3i_.js","./assets/__vite-browser-external-D9nP-7OZ.js","./assets/__vite-browser-external-vSHNPk4U.js","./assets/api-B-90dQBW.js","./assets/api-BXEuyZzy.js","./assets/api-C4yCuyj8.js","./assets/api-C7o-rpOG.js","./assets/api-DEJ9g6rC.js","./assets/api-S3AbGG1Y.js","./assets/api-TM1ovAQh.js","./assets/arrow-left-DImIhyNz.js","./assets/ban-Df0mQEiM.js","./assets/charts-dJOOw_Ev.js","./assets/common-DfTrUHWC.js","./assets/file-up-C9NTzWgm.js","./assets/images-BFyvBmw1.js","./assets/index-DgbepZM_.css","./assets/index-s471ojV9.js","./assets/memfs2opfs-J2SaV6Mi.js","./assets/nodefs-C1vI1P0t.js","./assets/opfs-ahp-DhJz0fbw.js","./assets/search-D-80qlBE.js","./assets/useMutation-hCoUaN8L.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
const CACHE = 'montemart-' + VERSION
// Copia local (base de datos dentro del programa): solo en las computadoras que la activaron.
// Se guarda aparte y se conserva entre versiones (los nombres cambian solo si cambia el archivo).
const COPIA = ["./assets/20261207000001_fundamentos-JS9K80CK.js","./assets/20261208000001_productos_inventario-DXh8Es5N.js","./assets/20261209000001_pos_caja-DdedpB3y.js","./assets/20261210000001_bloqueo_sistema-CfZQq3DI.js","./assets/20261211000001_credito_abonos-CbSIeobi.js","./assets/20261212000001_compras-_zmkAgLx.js","./assets/20261213000001_apartados-adGjrHoo.js","./assets/20261214000001_finanzas-EpRGnWOr.js","./assets/20261215000001_promociones-BkqBMno3.js","./assets/20261216000001_reportes-dpQez_Iw.js","./assets/20261217000001_rendimiento-CjGI_j03.js","./assets/20261218000001_moneda_iva_credito-BZLja2Zn.js","./assets/20261219000001_usuarios_sin_correo-BJkqAzqM.js","./assets/20261220000001_ventas_sin_conexion-DYiTDmdV.js","./assets/20261221000001_servidor_local_vinculo-GWZDl3tL.js","./assets/20261222000001_servidor_local_sync-Dn-FiZOH.js","./assets/20261223000001_servidor_local_recuperacion-3fBl3z0I.js","./assets/20261224000001_servidor_local_imagenes-FIhdDMxH.js","./assets/20261225000001_servidor_local_direcciones-DP5CDS4E.js","./assets/20261226000001_servidor_local_vinculo_automatico-DzUduRhh.js","./assets/20261227000001_sync_saldos_por_movimientos-C5yAa5KW.js","./assets/20261228000001_sync_varias_computadoras-7D2kQLXh.js","./assets/20261229000001_sync_codigos_repetidos_y_avisos-2zPi6YYt.js","./assets/20261230000001_sync_programa_sin_claves-sqaI1Ep5.js","./assets/20261231000001_sync_retirar_servidor-B62Umnr6.js","./assets/initdb-ClfUoPcB.wasm","./assets/pgcrypto.tar-3xBLYmQr.gz","./assets/pglite-B_GYKitX.wasm","./assets/pglite-CxES49tc.data","./assets/worker-DYWY7zOH.js","./assets/worker-Vp_RgiZ-.js"]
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

// Fotos de productos (Supabase Storage, otra dirección): en las computadoras con copia local se
// guardan para verlas sin internet. Cada foto nueva tiene un nombre nuevo, así que la guardada
// nunca queda vieja. La app manda la lista completa (GUARDAR_FOTOS): se bajan las que faltan y
// se borran las que ya no usa ningún producto.
const CACHE_FOTOS = 'montemart-copia-fotos'
const RUTA_FOTOS = '/storage/v1/object/public/product-images/'
async function bajarFoto(c, url) {
  const res = await fetch(url, { mode: 'cors', credentials: 'omit' })
  if (res.ok) await c.put(url, res.clone())
  return res
}
async function guardarFotos(urls) {
  const c = await caches.open(CACHE_FOTOS)
  const quedan = new Set(urls)
  for (const r of await c.keys()) if (!quedan.has(r.url)) await c.delete(r)
  const faltan = []
  for (const u of urls) if (!(await c.match(u))) faltan.push(u)
  // De a 4 a la vez, para no saturar el internet de la tienda.
  const trabajar = async () => { for (let u = faltan.shift(); u; u = faltan.shift()) await bajarFoto(c, u).catch(() => undefined) }
  await Promise.all([trabajar(), trabajar(), trabajar(), trabajar()])
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await (await caches.open(CACHE)).addAll(FILES)
    if (await copiaActiva()) await guardarCopia()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('montemart-') && k !== CACHE && k !== CACHE_COPIA && k !== CACHE_FOTOS) await caches.delete(k)
    await self.clients.claim()
  })())
})

// La aplicación pide aplicar la actualización cuando el usuario lo acepta.
self.addEventListener('message', (event) => {
  if (event.data === 'APLICAR_ACTUALIZACION') self.skipWaiting()
  // La app avisa que esta computadora trabaja sin internet: se guardan los archivos de la copia.
  if (event.data?.tipo === 'GUARDAR_FOTOS' && Array.isArray(event.data.urls)) {
    const urls = event.data.urls.filter((u) => typeof u === 'string' && new URL(u).pathname.startsWith(RUTA_FOTOS))
    event.waitUntil(copiaActiva().then((si) => (si ? guardarFotos(urls) : undefined)))
  }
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
  if (url.origin !== self.location.origin) {
    if (!url.pathname.startsWith(RUTA_FOTOS)) return
    event.respondWith((async () => {
      const c = await caches.open(CACHE_FOTOS)
      const hit = await c.match(req.url)
      if (hit) return hit
      if (!(await copiaActiva())) return fetch(req)
      return bajarFoto(c, req.url).catch(() => Response.error())
    })())
    return
  }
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

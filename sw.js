/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = 'f7cfc46d9903'
const FILES = ["./assets/00_base_local-HelRzpjF.js","./assets/10_local-GJ2_ItqX.js","./assets/AbonoModal-870KmNaQ.js","./assets/AbonosPage-bGIakkcI.js","./assets/ApartadosPage-Nj_EjXcs.js","./assets/AvisosSync-Cs-vAruU.js","./assets/BitacoraPage-DsfriKf_.js","./assets/CajasPage-vW16gnQA.js","./assets/CarteraPage-CnL5__oH.js","./assets/CashMovementModal-B2wrTwTB.js","./assets/CatalogosPage-D3xUtYyZ.js","./assets/CentroReportesPage-CB1m0C4x.js","./assets/ChecadorPage-CX3Ogfe8.js","./assets/ClientesPage-h0T7ILed.js","./assets/ComprasPage-Br1AQuj_.js","./assets/ConfiguracionPage-B0CKSkvz.js","./assets/CortePage-K5py1TTF.js","./assets/CotizacionesPage-D8KR_NOk.js","./assets/CustomerModal-BhQyVtKN.js","./assets/CxpPage-B_Vtts2v.js","./assets/DashboardPage-B5P4i-vX.js","./assets/DepartamentosPage-CFKkLWcR.js","./assets/DocumentoCompraPage-JlnzxY7k.js","./assets/DocumentoNuevoPage-BSVMEKWp.js","./assets/DocumentosPage-1lOnSMtf.js","./assets/EmpresaPage-CHmW4PfL.js","./assets/EstadoCuentaPage-C06lyulM.js","./assets/EstadoProveedorPage-H51tWF7F.js","./assets/EtiquetasPage-C4mictn_.js","./assets/ExistenciasPage-Bsk-UTx7.js","./assets/FacturasPage-DmEnd8Ef.js","./assets/FlujoPage-UCa5nRwe.js","./assets/GananciasPage-IpB2EtdP.js","./assets/ImportarPage-DgLaK5wA.js","./assets/InventarioFisicoPage-iLe6xqDA.js","./assets/InventarioValorPage-BNM0v_P9.js","./assets/KardexPage-B0yp51UY.js","./assets/LotesPage-BcOJdkmT.js","./assets/MovimientosFinPage-5eykqNVh.js","./assets/MovimientosPage-l9Icaeo2.js","./assets/OrdenesPage-Cr2IjSt3.js","./assets/PagoProveedorModal-Blh8aksZ.js","./assets/PosPage-BWYzX9If.js","./assets/ProductPicker-DD1nErnN.js","./assets/ProductoFormPage-BfKTyUnX.js","./assets/ProductosPage-Bof9U99b.js","./assets/ProductosVendidosPage-D14zBhqo.js","./assets/PromocionesPage-G0DYC_BK.js","./assets/ProveedoresPage-f3dBabn4.js","./assets/RespaldoPage-CaDpBwJM.js","./assets/ResultadosPage-CCxa-66T.js","./assets/RolesPage-Q_KhCD6u.js","./assets/SeriesPage-b177XmGW.js","./assets/SinConexionPage-DkmiZtwW.js","./assets/SucursalesPage-sOJx2I_L.js","./assets/TipoCambio-Ba_m_yAE.js","./assets/UsuariosPage-BFJ0VFe9.js","./assets/VentasPage-CKaqjHH6.js","./assets/VoidPaymentModal-C97OhDSt.js","./assets/__vite-browser-external-D9nP-7OZ.js","./assets/__vite-browser-external-yLlBd_Ez.js","./assets/api-C1LDo2a3.js","./assets/api-C1h1QUuG.js","./assets/api-C6SD2HDf.js","./assets/api-CVBka2Dw.js","./assets/api-CWXibXVS.js","./assets/api-cnsugfko.js","./assets/api-t9Yys8Eo.js","./assets/arrow-left-DH-jIwRm.js","./assets/ban-D3AIIT-O.js","./assets/charts-mej4MVHm.js","./assets/common-Btwz9Esq.js","./assets/file-up-FIevBOFL.js","./assets/images-B26JAWBL.js","./assets/index-ChJprUSC.js","./assets/index-DgbepZM_.css","./assets/memfs2opfs-J2SaV6Mi.js","./assets/nodefs-C1vI1P0t.js","./assets/opfs-ahp-DhJz0fbw.js","./assets/search-BZrTkmW7.js","./assets/useMutation-ZgPV9hPt.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
const CACHE = 'montemart-' + VERSION
// Copia local (base de datos dentro del programa): solo en las computadoras que la activaron.
// Se guarda aparte y se conserva entre versiones (los nombres cambian solo si cambia el archivo).
const COPIA = ["./assets/20261207000001_fundamentos-JS9K80CK.js","./assets/20261208000001_productos_inventario-DXh8Es5N.js","./assets/20261209000001_pos_caja-DdedpB3y.js","./assets/20261210000001_bloqueo_sistema-CfZQq3DI.js","./assets/20261211000001_credito_abonos-CbSIeobi.js","./assets/20261212000001_compras-_zmkAgLx.js","./assets/20261213000001_apartados-adGjrHoo.js","./assets/20261214000001_finanzas-EpRGnWOr.js","./assets/20261215000001_promociones-BkqBMno3.js","./assets/20261216000001_reportes-dpQez_Iw.js","./assets/20261217000001_rendimiento-CjGI_j03.js","./assets/20261218000001_moneda_iva_credito-BZLja2Zn.js","./assets/20261219000001_usuarios_sin_correo-BJkqAzqM.js","./assets/20261220000001_ventas_sin_conexion-DYiTDmdV.js","./assets/20261221000001_servidor_local_vinculo-GWZDl3tL.js","./assets/20261222000001_servidor_local_sync-Dn-FiZOH.js","./assets/20261223000001_servidor_local_recuperacion-3fBl3z0I.js","./assets/20261224000001_servidor_local_imagenes-FIhdDMxH.js","./assets/20261225000001_servidor_local_direcciones-DP5CDS4E.js","./assets/20261226000001_servidor_local_vinculo_automatico-DzUduRhh.js","./assets/20261227000001_sync_saldos_por_movimientos-C5yAa5KW.js","./assets/20261228000001_sync_varias_computadoras-7D2kQLXh.js","./assets/20261229000001_sync_codigos_repetidos_y_avisos-2zPi6YYt.js","./assets/20261230000001_sync_programa_sin_claves-sqaI1Ep5.js","./assets/20261231000001_sync_retirar_servidor-B62Umnr6.js","./assets/20261231000002_movimiento_caja_sin_repetir-C_vVUuSa.js","./assets/initdb-ClfUoPcB.wasm","./assets/pgcrypto.tar-3xBLYmQr.gz","./assets/pglite-B_GYKitX.wasm","./assets/pglite-CxES49tc.data","./assets/worker-B9d7rMpL.js","./assets/worker-DYWY7zOH.js"]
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

/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = 'e60ab0d35e2a'
const FILES = ["./assets/00_base_local-HelRzpjF.js","./assets/10_local-GJ2_ItqX.js","./assets/AbonoModal-BqJpb2U7.js","./assets/AbonosPage-CMDnMYEj.js","./assets/ApartadosPage-CM0wN0ie.js","./assets/AvisosSync-ClhDt3LD.js","./assets/BitacoraPage-CTVN0A4X.js","./assets/CajasPage-D5hRsA2j.js","./assets/CarteraPage-DJVkx78v.js","./assets/CashMovementModal-B5hMegeO.js","./assets/CatalogosPage-D3huuv_I.js","./assets/CentroReportesPage-DSIxPmm8.js","./assets/ChecadorPage-DT7K6xFx.js","./assets/ClientesPage-CWmA4N7M.js","./assets/ComprasPage-BB1TSxhO.js","./assets/ConfiguracionPage-BzG9nXQH.js","./assets/CortePage-B1wH0HEs.js","./assets/CotizacionesPage-PGBxJI5W.js","./assets/CustomerModal-CA2oBBfX.js","./assets/CxpPage-DQdd21U3.js","./assets/DashboardPage-7ysOeU0g.js","./assets/DepartamentosPage-_7o0iPwn.js","./assets/DocumentoCompraPage-ML6LsJpx.js","./assets/DocumentoNuevoPage-CK7MoRkm.js","./assets/DocumentosPage-D9k3fH-i.js","./assets/EmpresaPage-B-8xfQuY.js","./assets/EstadoCuentaPage-BlZ-BoTh.js","./assets/EstadoProveedorPage-DB_D7GK-.js","./assets/EtiquetasPage-CapQTf_1.js","./assets/ExistenciasPage-NEakKA2Z.js","./assets/FacturasPage-Bq2DHyCj.js","./assets/FlujoPage-DnBqAelT.js","./assets/GananciasPage-Br-No29M.js","./assets/ImportarPage-DBNwZAr7.js","./assets/InventarioFisicoPage-BGIkr4bz.js","./assets/InventarioValorPage-KVhCt4MO.js","./assets/KardexPage-C6lUSLG0.js","./assets/LotesPage-DzEzoD7T.js","./assets/MovimientosFinPage-CQn3AxaR.js","./assets/MovimientosPage-CEbmVLTu.js","./assets/OrdenesPage-DPf9gZ1y.js","./assets/PagoProveedorModal-CVHnK7m5.js","./assets/PosPage-D21UgCis.js","./assets/ProductPicker-jTYGkibi.js","./assets/ProductoFormPage-DcT85dnI.js","./assets/ProductosPage-DSyFEKjl.js","./assets/ProductosVendidosPage-IT-9DbUB.js","./assets/PromocionesPage-BO8TZefb.js","./assets/ProveedoresPage-BRK94ame.js","./assets/RespaldoPage-DZn-nWCV.js","./assets/ResultadosPage-8Inj2Srl.js","./assets/RolesPage-CkHUp_V-.js","./assets/SeriesPage-CyRuVjLn.js","./assets/SinConexionPage-CKFW1OPu.js","./assets/SucursalesPage-D04VBZ9m.js","./assets/TipoCambio-kkgZRzHy.js","./assets/UsuariosPage-Cy4I_j0I.js","./assets/VentasPage-DPpeA9tu.js","./assets/VoidPaymentModal-DHWBQh8B.js","./assets/__vite-browser-external-D9nP-7OZ.js","./assets/__vite-browser-external-MQqtgIrj.js","./assets/api-BJw-2ScS.js","./assets/api-BhVxhP7d.js","./assets/api-C2ETB-zY.js","./assets/api-DDnxvpBk.js","./assets/api-DSPWZ9rS.js","./assets/api-gxER3BB-.js","./assets/api-hFOnreZN.js","./assets/arrow-left-DyBWzCgD.js","./assets/ban-QLxVq8tQ.js","./assets/charts-Ai2PD8N6.js","./assets/common-DDdZiyqN.js","./assets/file-up-BZiNwXEm.js","./assets/images-mkM8fNli.js","./assets/index-DgbepZM_.css","./assets/index-DnPTAhtT.js","./assets/memfs2opfs-J2SaV6Mi.js","./assets/nodefs-C1vI1P0t.js","./assets/opfs-ahp-DhJz0fbw.js","./assets/search-7BqjsUTa.js","./assets/useMutation-t53KBIY7.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
const CACHE = 'montemart-' + VERSION
// Copia local (base de datos dentro del programa): solo en las computadoras que la activaron.
// Se guarda aparte y se conserva entre versiones (los nombres cambian solo si cambia el archivo).
const COPIA = ["./assets/20261207000001_fundamentos-JS9K80CK.js","./assets/20261208000001_productos_inventario-DXh8Es5N.js","./assets/20261209000001_pos_caja-DdedpB3y.js","./assets/20261210000001_bloqueo_sistema-CfZQq3DI.js","./assets/20261211000001_credito_abonos-CbSIeobi.js","./assets/20261212000001_compras-_zmkAgLx.js","./assets/20261213000001_apartados-adGjrHoo.js","./assets/20261214000001_finanzas-EpRGnWOr.js","./assets/20261215000001_promociones-BkqBMno3.js","./assets/20261216000001_reportes-dpQez_Iw.js","./assets/20261217000001_rendimiento-CjGI_j03.js","./assets/20261218000001_moneda_iva_credito-BZLja2Zn.js","./assets/20261219000001_usuarios_sin_correo-BJkqAzqM.js","./assets/20261220000001_ventas_sin_conexion-DYiTDmdV.js","./assets/20261221000001_servidor_local_vinculo-GWZDl3tL.js","./assets/20261222000001_servidor_local_sync-Dn-FiZOH.js","./assets/20261223000001_servidor_local_recuperacion-3fBl3z0I.js","./assets/20261224000001_servidor_local_imagenes-FIhdDMxH.js","./assets/20261225000001_servidor_local_direcciones-DP5CDS4E.js","./assets/20261226000001_servidor_local_vinculo_automatico-DzUduRhh.js","./assets/20261227000001_sync_saldos_por_movimientos-C5yAa5KW.js","./assets/20261228000001_sync_varias_computadoras-7D2kQLXh.js","./assets/20261229000001_sync_codigos_repetidos_y_avisos-2zPi6YYt.js","./assets/20261230000001_sync_programa_sin_claves-sqaI1Ep5.js","./assets/20261231000001_sync_retirar_servidor-B62Umnr6.js","./assets/20261231000002_movimiento_caja_sin_repetir-C_vVUuSa.js","./assets/initdb-ClfUoPcB.wasm","./assets/pgcrypto.tar-3xBLYmQr.gz","./assets/pglite-B_GYKitX.wasm","./assets/pglite-CxES49tc.data","./assets/worker-BjpIsErq.js","./assets/worker-DYWY7zOH.js"]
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

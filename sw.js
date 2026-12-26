/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '494043c95ca6'
const FILES = ["./assets/00_base_local-HelRzpjF.js","./assets/10_local-GJ2_ItqX.js","./assets/AbonoModal-M0bG_Uje.js","./assets/AbonosPage-BMrFwM2Q.js","./assets/ApartadosPage-DELngIOO.js","./assets/AvisosSync-D7v7ZJyJ.js","./assets/BitacoraPage-DtUIQEK1.js","./assets/CajasPage-D-rUCKfc.js","./assets/CarteraPage-W6oXiszH.js","./assets/CashMovementModal-7vDAv7E0.js","./assets/CatalogosPage-BcntHaE3.js","./assets/CentroReportesPage-B58rpTcV.js","./assets/ChecadorPage-CYhb2E1O.js","./assets/ClientesPage-BG0Jxnw0.js","./assets/ComprasPage-Yrm3B9zi.js","./assets/ConfiguracionPage-DfYrOeLP.js","./assets/CortePage-_8-QENqh.js","./assets/CotizacionesPage-DGms0X0h.js","./assets/CustomerModal-DnUf9NM1.js","./assets/CxpPage-U8J0zQDp.js","./assets/DashboardPage-D_6g_pSp.js","./assets/DepartamentosPage-CdHEsk-t.js","./assets/DocumentoCompraPage-DEyt9Euq.js","./assets/DocumentoNuevoPage-DmEGgopw.js","./assets/DocumentosPage-D3hvqrch.js","./assets/EmpresaPage-D4oWUZOB.js","./assets/EstadoCuentaPage-CPTiJqVC.js","./assets/EstadoProveedorPage-BQQE2ohV.js","./assets/EtiquetasPage-ClTLVuG3.js","./assets/ExistenciasPage-DTR9NpfN.js","./assets/FacturasPage-BEEamH98.js","./assets/FlujoPage-CdRxJrWy.js","./assets/GananciasPage-DP34Agsi.js","./assets/ImportarPage-DtrE99Z8.js","./assets/InventarioFisicoPage-BI7fLdl7.js","./assets/InventarioValorPage-awxsJLa4.js","./assets/KardexPage-CB1GqkmS.js","./assets/LotesPage-D2tEgw3u.js","./assets/MovimientosFinPage-DNNA2q63.js","./assets/MovimientosPage-os_x6fGV.js","./assets/OrdenesPage-CKVBrM4u.js","./assets/PagoProveedorModal-QoULVn1J.js","./assets/PosPage-D-Hi-bQ9.js","./assets/ProductPicker-D19blQGU.js","./assets/ProductoFormPage-BpOf7wD3.js","./assets/ProductosPage-uSU2BcCE.js","./assets/ProductosVendidosPage-BneNKjR1.js","./assets/PromocionesPage-KKpSBYts.js","./assets/ProveedoresPage-DFjihlh-.js","./assets/RespaldoPage-R-KMa-B4.js","./assets/ResultadosPage-CDymdmZJ.js","./assets/RolesPage-DPKYNuKN.js","./assets/SeriesPage-DtPqUm1r.js","./assets/SinConexionPage-DsEOHADP.js","./assets/SucursalesPage-DI_0mj1p.js","./assets/TipoCambio-BscCsEY4.js","./assets/UsuariosPage-BZB5eMjm.js","./assets/VentasPage-CXsj2ROY.js","./assets/VoidPaymentModal-BEPESkUf.js","./assets/__vite-browser-external-D9nP-7OZ.js","./assets/__vite-browser-external-Ox6l_Htw.js","./assets/api-ByptBQh3.js","./assets/api-CCgRRJzz.js","./assets/api-CIQfpiHR.js","./assets/api-CXAoLayC.js","./assets/api-CoOAjvxq.js","./assets/api-D-POLeb4.js","./assets/api-DjLZM9FE.js","./assets/arrow-left-0xzAdJHz.js","./assets/ban-eAn8GBiN.js","./assets/charts-BC6BBC2R.js","./assets/common-BlbnJCNX.js","./assets/file-up-RbSe9ggY.js","./assets/images-Bot99f-b.js","./assets/index-D36myJ3n.js","./assets/index-DgbepZM_.css","./assets/memfs2opfs-J2SaV6Mi.js","./assets/nodefs-C1vI1P0t.js","./assets/opfs-ahp-DhJz0fbw.js","./assets/search-eGU-es9S.js","./assets/useMutation-CjaO0O4G.js","./brand/logo-ticket.svg","./brand/logo.svg","./favicon.svg","./index.html"]
const CACHE = 'montemart-' + VERSION
// Copia local (base de datos dentro del programa): solo en las computadoras que la activaron.
// Se guarda aparte y se conserva entre versiones (los nombres cambian solo si cambia el archivo).
const COPIA = ["./assets/20261207000001_fundamentos-JS9K80CK.js","./assets/20261208000001_productos_inventario-DXh8Es5N.js","./assets/20261209000001_pos_caja-DdedpB3y.js","./assets/20261210000001_bloqueo_sistema-CfZQq3DI.js","./assets/20261211000001_credito_abonos-CbSIeobi.js","./assets/20261212000001_compras-_zmkAgLx.js","./assets/20261213000001_apartados-adGjrHoo.js","./assets/20261214000001_finanzas-EpRGnWOr.js","./assets/20261215000001_promociones-BkqBMno3.js","./assets/20261216000001_reportes-dpQez_Iw.js","./assets/20261217000001_rendimiento-CjGI_j03.js","./assets/20261218000001_moneda_iva_credito-BZLja2Zn.js","./assets/20261219000001_usuarios_sin_correo-BJkqAzqM.js","./assets/20261220000001_ventas_sin_conexion-DYiTDmdV.js","./assets/20261221000001_servidor_local_vinculo-GWZDl3tL.js","./assets/20261222000001_servidor_local_sync-Dn-FiZOH.js","./assets/20261223000001_servidor_local_recuperacion-3fBl3z0I.js","./assets/20261224000001_servidor_local_imagenes-FIhdDMxH.js","./assets/20261225000001_servidor_local_direcciones-DP5CDS4E.js","./assets/20261226000001_servidor_local_vinculo_automatico-DzUduRhh.js","./assets/20261227000001_sync_saldos_por_movimientos-C5yAa5KW.js","./assets/20261228000001_sync_varias_computadoras-7D2kQLXh.js","./assets/20261229000001_sync_codigos_repetidos_y_avisos-2zPi6YYt.js","./assets/20261230000001_sync_programa_sin_claves-sqaI1Ep5.js","./assets/20261231000001_sync_retirar_servidor-B62Umnr6.js","./assets/initdb-ClfUoPcB.wasm","./assets/pgcrypto.tar-3xBLYmQr.gz","./assets/pglite-B_GYKitX.wasm","./assets/pglite-CxES49tc.data","./assets/worker-5tXymlZq.js","./assets/worker-DYWY7zOH.js"]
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

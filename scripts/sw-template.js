/* Ferretería MonteMart · trabajador de servicio (generado en cada compilación).
 * Guarda una copia del sistema en la computadora para que abra aunque no haya
 * internet. No guarda datos del negocio: las ventas sin conexión las guarda la
 * propia aplicación y las envía al servidor al volver la conexión.
 * Las consultas a Supabase nunca pasan por aquí. */
const VERSION = '__VERSION__'
const FILES = __FILES__
const CACHE = 'montemart-' + VERSION
// Copia local (base de datos dentro del programa): solo en las computadoras que la activaron.
// Se guarda aparte y se conserva entre versiones (los nombres cambian solo si cambia el archivo).
const COPIA = __COPIA__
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

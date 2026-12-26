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

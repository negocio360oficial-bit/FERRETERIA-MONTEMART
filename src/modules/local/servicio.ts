// La copia local en la app: se abre en segundo plano (solo en las computadoras donde se
// activó), se sincroniza con la nube cada pocos segundos y atiende a la app sin internet.
import { useSyncExternalStore } from 'react'
import { isOnline } from '@/modules/offline/connectivity'
import { MotorLocal, type EstadoLocal } from './motor'
import { Nube, SinNube } from './nube'
import { ServidorLocal } from './servidor'

const CLAVE = 'montemart.copia_local'
const CADA_MS = 15_000

export type Activacion = { empresa: string; nombre: string; desde: string }
export type EstadoCopia = { activa: boolean; abriendo: boolean; lista: boolean; error: string | null; local: EstadoLocal | null }

let config: { url: string; clave: string } | null = null
let servidor: Promise<ServidorLocal> | null = null
let estado: EstadoCopia = { activa: false, abriendo: false, lista: false, error: null, local: null }
const oyentes = new Set<() => void>()
let pronto: ReturnType<typeof setTimeout> | null = null
let activando = false
let fotosGuardadas = 0
const FOTOS_CADA_MS = 20 * 60_000

function poner(e: Partial<EstadoCopia>) {
  estado = { ...estado, ...e }
  oyentes.forEach((f) => f())
}

export function activacion(): Activacion | null {
  try {
    const v = typeof localStorage === 'undefined' ? null : localStorage.getItem(CLAVE)
    return v ? (JSON.parse(v) as Activacion) : null
  } catch {
    return null
  }
}

/**
 * Operaciones hechas en esta computadora que aún no están en la nube. Espera a que la copia
 * abra (un par de segundos al iniciar); mientras no tenga la copia inicial completa es 0
 * (todo va a la nube).
 */
export async function pendientes(): Promise<number> {
  if (!estado.lista) await obtenerServidor().catch(() => undefined)
  return estado.local?.copia_inicial ? estado.local.pendientes : 0
}

const CLAVE_BORRAR = 'montemart.copia_local_borrar'

export function configurarCopia(url: string, clave: string) {
  config = { url, clave }
  if (typeof localStorage !== 'undefined' && localStorage.getItem(CLAVE_BORRAR) && activacion() == null) void borrarCopia()
  estado = { ...estado, activa: activacion() != null }
  if (estado.activa) void obtenerServidor().catch(() => undefined)
}

async function abrirBase() {
  const { PGliteWorker } = await import('@electric-sql/pglite/worker')
  return PGliteWorker.create(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
}

/** Abre la copia (la primera vez prepara la base: puede tardar unos segundos). */
export function obtenerServidor(): Promise<ServidorLocal> {
  if (!config) return Promise.reject(new Error('Copia local sin configurar'))
  if (!servidor) {
    const c = config
    poner({ abriendo: true, error: null })
    servidor = (async () => {
      const db = await abrirBase()
      const motor = await MotorLocal.abrir(db, new Nube(c.url, c.clave))
      const srv = await ServidorLocal.crear(motor)
      srv.alCambiar = () => { void refrescar(); sincronizarPronto(1500) }
      await refrescar(srv)
      // Se activó pero se cerró antes de vincular (nunca llegó a copiar nada): queda como antes.
      if (!estado.local?.vinculada && !activando) { localStorage.removeItem(CLAVE); poner({ activa: false }) }
      poner({ abriendo: false, lista: true })
      // Que el programa guarde los archivos de la base para abrir sin internet.
      void navigator.serviceWorker?.ready.then((r) => r.active?.postMessage('GUARDAR_COPIA_LOCAL')).catch(() => undefined)
      setInterval(() => sincronizarPronto(0), CADA_MS)
      if (typeof window !== 'undefined') window.addEventListener('online', () => sincronizarPronto(500))
      sincronizarPronto(500)
      return srv
    })()
    servidor.catch((e) => { servidor = null; poner({ abriendo: false, error: (e as Error).message }) })
  }
  return servidor
}

async function refrescar(srv?: ServidorLocal) {
  const s = srv ?? (await servidor)
  if (s) poner({ local: await s.motor.estado() })
}

/** Pide un ciclo de sincronización (solo una pestaña sincroniza a la vez). */
export function sincronizarPronto(ms: number) {
  if (pronto) clearTimeout(pronto)
  pronto = setTimeout(() => { pronto = null; void sincronizarYa().catch(() => undefined) }, ms)
}

export async function sincronizarYa() {
  if (!servidor || !isOnline()) { await refrescar().catch(() => undefined); return }
  const srv = await servidor
  const ciclo = async () => {
    try { await srv.motor.sincronizar() } catch (e) { if (!(e instanceof SinNube)) console.warn('Sincronización:', (e as Error).message) }
    await refrescar(srv)
    if (estado.local?.copia_inicial && !estado.local.error) void guardarFotos(srv).catch(() => undefined)
  }
  if (typeof navigator !== 'undefined' && navigator.locks) await navigator.locks.request('montemart-sincronizar', { ifAvailable: true }, async (l) => { if (l) await ciclo() })
  else await ciclo()
}

/** Cada 20 minutos (con internet) pide al trabajador de servicio guardar las fotos de los productos. */
async function guardarFotos(srv: ServidorLocal, ya = false) {
  if (!config || (!ya && Date.now() - fotosGuardadas < FOTOS_CADA_MS)) return
  const sw = (await navigator.serviceWorker?.ready.catch(() => null))?.active
  if (!sw) return
  fotosGuardadas = Date.now()
  const base = `${config.url.replace(/\/$/, '')}/storage/v1/object/public/product-images/`
  sw.postMessage({ tipo: 'GUARDAR_FOTOS', urls: (await srv.motor.rutasFotos()).map((p) => base + p) })
}

/** Borra la base local, sus archivos y fotos (después de desactivar; la página ya no la tiene abierta). */
async function borrarCopia() {
  try {
    for (const d of (await indexedDB.databases?.()) ?? []) if (d.name?.includes('montemart-copia')) indexedDB.deleteDatabase(d.name)
    for (const k of ['montemart-copia-archivos', 'montemart-copia-fotos']) await caches.delete(k)
    localStorage.removeItem(CLAVE_BORRAR)
  } catch (e) {
    console.warn('No se pudo borrar la copia local:', (e as Error).message)
  }
}

/**
 * Deja de trabajar sin internet en esta computadora: solo con internet y sin nada por enviar.
 * La nube la revoca (con el permiso de quien lo pide) y luego se borra la copia, con las huellas
 * de contraseñas que guardaba.
 */
export async function desactivarCopia(revocar: (nodo: string) => Promise<void>) {
  const srv = await obtenerServidor()
  await sincronizarYa()
  const st = await srv.motor.estado()
  if (!isOnline()) throw new Error('Para desactivarlo hace falta internet')
  if (st.pendientes > 0) throw new Error(`Esta computadora todavía tiene ${st.pendientes} operaciones por enviar a la nube. Espere a que se envíen.`)
  if (st.nodo_id) await revocar(st.nodo_id)
  localStorage.setItem(CLAVE_BORRAR, '1')
  localStorage.removeItem(CLAVE)
  location.reload()
}

/**
 * Activa el trabajo sin internet en esta computadora: la dueña o un administrador
 * (con su sesión de la nube) la vincula y se copian los datos. Se guarda la huella de
 * su contraseña para que pueda entrar sin internet.
 */
export async function activarCopia(p: { sesion: string; refresh: string | null; empresa: string; nombre: string; userId: string; email: string; password: string }) {
  if (activacion()) throw new Error('Esta computadora ya trabaja sin internet')
  localStorage.setItem(CLAVE, JSON.stringify({ empresa: p.empresa, nombre: p.nombre, desde: new Date().toISOString() } satisfies Activacion))
  poner({ activa: true })
  activando = true
  // Que el navegador no borre la copia para liberar espacio.
  void navigator.storage?.persist?.().catch(() => false)
  try {
    const srv = await obtenerServidor()
    await srv.motor.vincular(p.sesion, p.empresa, p.nombre)
    await srv.sesiones.recordar(p.userId, p.email, p.password, p.refresh)
    await refrescar(srv)
  } catch (e) {
    // Si no se pudo copiar, la computadora sigue como antes (solo con internet).
    const srv = await servidor?.catch(() => null)
    const st = srv ? await srv.motor.estado().catch(() => null) : null
    if (!st?.vinculada) { localStorage.removeItem(CLAVE); poner({ activa: false }) }
    throw e
  } finally {
    activando = false
  }
}

export const useCopiaLocal = () =>
  useSyncExternalStore((cb) => { oyentes.add(cb); return () => oyentes.delete(cb) }, () => estado, () => estado)

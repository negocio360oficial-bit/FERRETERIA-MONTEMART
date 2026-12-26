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

export function configurarCopia(url: string, clave: string) {
  config = { url, clave }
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
  }
  if (typeof navigator !== 'undefined' && navigator.locks) await navigator.locks.request('montemart-sincronizar', { ifAvailable: true }, async (l) => { if (l) await ciclo() })
  else await ciclo()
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

// ¿Hay conexión con el servidor? Se detecta por las propias consultas a Supabase
// (si fallan por red, no hay conexión) y por los avisos del navegador. Sin conexión,
// se prueba cada 15 segundos hasta que vuelva.
import { useSyncExternalStore } from 'react'
import { servidorLocal } from '@/lib/servidor'

const hasWindow = typeof window !== 'undefined'
// Con el servidor de la tienda el sistema está en la red del local (o en esta misma
// computadora): que Windows diga «sin internet» no significa que no responda. Se confía
// solo en las respuestas del propio servidor.
let online = hasWindow && !servidorLocal ? navigator.onLine : true
let probeUrl: string | null = null
let probeHeaders: Record<string, string> = {}
let timer: ReturnType<typeof setInterval> | null = null
const listeners = new Set<() => void>()

function set(v: boolean) {
  if (v === online) return
  online = v
  listeners.forEach((l) => l())
  if (!v && !timer) timer = setInterval(() => void probe(), 15_000)
  if (v && timer) { clearInterval(timer); timer = null }
}

/** Cualquier respuesta del servidor (aunque sea un error) significa que hay conexión. */
async function probe() {
  if (!probeUrl) return
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 6000)
  try { await fetch(probeUrl, { headers: probeHeaders, cache: 'no-store', signal: ctrl.signal }); set(true) } catch { set(false) } finally { clearTimeout(t) }
}

export function configureProbe(url: string, headers: Record<string, string>) {
  probeUrl = url; probeHeaders = headers
  if (!hasWindow) return
  window.addEventListener('offline', () => (servidorLocal ? void probe() : set(false)))
  window.addEventListener('online', () => void probe())
  if (!online) timer = setInterval(() => void probe(), 15_000)
  // Con el servidor de la tienda se revisa cada 20 segundos: si la computadora principal
  // se apaga (p. ej., se fue la luz), la caja pasa sola a vender con su copia aunque
  // nadie esté tocando el sistema.
  if (servidorLocal) setInterval(() => { if (online) void probe() }, 20_000)
}

/** fetch para Supabase que avisa si se perdió o volvió la conexión. */
export const trackedFetch: typeof fetch = async (input, init) => {
  try {
    const res = await fetch(input, init)
    set(true)
    return res
  } catch (e) {
    // Un fallo suelto no basta: se confirma con una prueba antes de pasar a «sin conexión».
    if (!(init?.signal?.aborted) && (e as Error)?.name !== 'AbortError') void probe()
    throw e
  }
}

export const isOnline = () => online
export const checkNow = () => probe()
export const useOnline = () => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb) }, () => online, () => true)

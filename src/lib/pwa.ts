// Copia del sistema en la computadora (trabajador de servicio): permite abrirlo sin
// internet. Las actualizaciones se aplican cuando el usuario lo acepta, para no
// recargar la pantalla a mitad de una venta.
import { useSyncExternalStore } from 'react'
import { servidorLocal } from '@/lib/servidor'

let waiting: ServiceWorker | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
  if (!window.isSecureContext || servidorLocal) return // https (o esta misma computadora); el servidor de la tienda no lo usa
  void navigator.serviceWorker.register('./sw.js').then((reg) => {
    const track = (w: ServiceWorker | null) => {
      if (!w) return
      w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) { waiting = w; emit() }
      })
    }
    if (reg.waiting && navigator.serviceWorker.controller) { waiting = reg.waiting; emit() }
    track(reg.installing)
    reg.addEventListener('updatefound', () => track(reg.installing))
    // Revisa si hay versión nueva cada 30 minutos (si hay internet).
    setInterval(() => { if (navigator.onLine) void reg.update().catch(() => undefined) }, 30 * 60_000)
  }).catch(() => undefined)
  let reloading = false
  // Solo al aplicar una actualización: la primera vez que se instala no hace falta recargar
  // (y recargar podría cortar lo que se está haciendo, p. ej. activar la copia local).
  const habia = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !habia) return
    reloading = true
    location.reload()
  })
}

export function applyUpdate() { waiting?.postMessage('APLICAR_ACTUALIZACION') }

export function useUpdateAvailable() {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb) }, () => waiting !== null)
}

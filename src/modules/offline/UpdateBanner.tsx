import { applyUpdate, useUpdateAvailable } from '@/lib/pwa'

/** Aviso de versión nueva del sistema: se aplica cuando el usuario quiere (no a mitad de una venta). */
export function UpdateBanner() {
  const available = useUpdateAvailable()
  if (!available) return null
  return (
    <div className="fixed inset-x-0 bottom-0 z-50 flex flex-wrap items-center justify-center gap-3 bg-sky-900 px-4 py-2 text-sm text-white">
      <span>Hay una versión nueva del sistema.</span>
      <button type="button" className="rounded bg-white px-3 py-1 font-medium text-sky-900" onClick={applyUpdate}>Actualizar ahora</button>
    </div>
  )
}

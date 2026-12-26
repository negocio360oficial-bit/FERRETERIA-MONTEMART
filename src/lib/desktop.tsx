// Programa de Windows: descarga desde la página y detección cuando ya se está usando.
import { Download } from 'lucide-react'
import { cx } from '@/components/ui'
import { servidorLocal } from '@/lib/servidor'

/** El instalador se publica junto con el sistema (carpeta descargas/ de GitHub Pages). */
export const WINDOWS_DOWNLOAD_URL = 'https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/descargas/FerreteriaMonteMart-Programa.exe'

const KEY = 'montemart-escritorio'
// El programa de Windows abre el sistema con «?escritorio=N» (ventana de Edge en modo aplicación):
// 1 = versión 2 (solo abría la nube), 3 = programa único (principal o caja; abre la nube solo si
// no encuentra la computadora principal), 4 = programa liviano (la copia local vive en el
// propio sistema, ARQUITECTURA §12). Se recuerda solo en esa ventana (sessionStorage).
try {
  const v = new URLSearchParams(location.search).get('escritorio')
  if (v !== null) sessionStorage.setItem(KEY, v || '1')
} catch { /* sin almacenamiento */ }

/** true dentro del programa de Windows (versión 2: Edge en modo aplicación; versión 1: «MonteMartEscritorio/» en la identificación). */
export const isDesktopApp = () => {
  if (typeof navigator !== 'undefined' && /MonteMartEscritorio\//.test(navigator.userAgent)) return true
  try { return !!sessionStorage.getItem(KEY) } catch { return false }
}

/** Programa de Windows anterior al programa único (no trabaja sin internet): conviene reinstalar. */
export const isOldDesktopApp = () => {
  if (servidorLocal) return false
  if (typeof navigator !== 'undefined' && /MonteMartEscritorio\//.test(navigator.userAgent)) return true
  try { return sessionStorage.getItem(KEY) === '1' } catch { return false }
}

/** Aviso dentro del programa anterior: hay uno nuevo que funciona sin internet. */
export function OldDesktopNotice() {
  if (!isOldDesktopApp()) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900" data-testid="aviso-programa-nuevo">
      <span>Hay un programa nuevo para Windows que sigue funcionando sin internet. Instálelo en esta computadora (reemplaza a este).</span>
      <a href={WINDOWS_DOWNLOAD_URL} rel="noopener" className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 hover:underline">
        <Download className="size-4" /> Descargar programa nuevo
      </a>
    </div>
  )
}

/** Enlace para descargar el programa; no se muestra dentro del propio programa. */
export function DownloadWindowsLink({ className, compact = false }: { className?: string; compact?: boolean }) {
  if (isDesktopApp() || servidorLocal) return null
  return (
    <a href={WINDOWS_DOWNLOAD_URL} rel="noopener" className={cx('inline-flex items-center gap-1.5 hover:underline', className)}
      title="Instala el sistema como programa en una computadora con Windows 10 u 11 (64 bits)">
      <Download className={compact ? 'size-3' : 'size-4'} />
      {compact ? 'Programa para Windows' : 'Descargar programa para Windows'}
    </a>
  )
}

/** Programa liviano (versión 4): el sistema guarda su copia en esta computadora si se activa. */
export const isProgramaLiviano = () => {
  try { return sessionStorage.getItem(KEY) === '4' } catch { return false }
}

// Programa de Windows: descarga desde la página y detección cuando ya se está usando.
import { Download } from 'lucide-react'
import { cx } from '@/components/ui'
import { servidorLocal } from '@/lib/servidor'

/** El instalador se publica junto con el sistema (carpeta descargas/ de GitHub Pages). */
export const WINDOWS_DOWNLOAD_URL = 'https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/descargas/FerreteriaMonteMart-Setup.exe'

const KEY = 'montemart-escritorio'
// El programa de Windows abre el sistema con «?escritorio=1» (ventana de Edge en modo aplicación).
// Se recuerda solo en esa ventana (sessionStorage): es una preferencia de pantalla, no un dato.
try { if (new URLSearchParams(location.search).has('escritorio')) sessionStorage.setItem(KEY, '1') } catch { /* sin almacenamiento */ }

/** true dentro del programa de Windows (versión 2: Edge en modo aplicación; versión 1: «MonteMartEscritorio/» en la identificación). */
export const isDesktopApp = () => {
  if (typeof navigator !== 'undefined' && /MonteMartEscritorio\//.test(navigator.userAgent)) return true
  try { return sessionStorage.getItem(KEY) === '1' } catch { return false }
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

// Programa de Windows: descarga desde la página y detección cuando ya se está usando.
import { Download } from 'lucide-react'
import { cx } from '@/components/ui'

/** El instalador se publica junto con el sistema (carpeta descargas/ de GitHub Pages). */
export const WINDOWS_DOWNLOAD_URL = 'https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/descargas/FerreteriaMonteMart-Setup.exe'

/** true dentro del programa de Windows (agrega «MonteMartEscritorio/x.y.z» a su identificación). */
export const isDesktopApp = () => typeof navigator !== 'undefined' && /MonteMartEscritorio\//.test(navigator.userAgent)

/** Enlace para descargar el programa; no se muestra dentro del propio programa. */
export function DownloadWindowsLink({ className, compact = false }: { className?: string; compact?: boolean }) {
  if (isDesktopApp()) return null
  return (
    <a href={WINDOWS_DOWNLOAD_URL} rel="noopener" className={cx('inline-flex items-center gap-1.5 hover:underline', className)}
      title="Instala el sistema como programa en una computadora con Windows 10 u 11 (64 bits)">
      <Download className={compact ? 'size-3' : 'size-4'} />
      {compact ? 'Programa para Windows' : 'Descargar programa para Windows'}
    </a>
  )
}

// Borra la compilación anterior publicada en la raíz (solo assets/ generados),
// para que GitHub Pages no acumule archivos viejos.
import { rmSync } from 'node:fs'
rmSync(new URL('../assets', import.meta.url), { recursive: true, force: true })

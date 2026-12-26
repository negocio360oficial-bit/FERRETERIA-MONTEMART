import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))

// GitHub Pages publica la RAÍZ de la rama main. Por eso:
//  - el código fuente (y su index.html de desarrollo) vive en src/
//  - `npm run build` genera el sitio en la raíz del repo: index.html + assets/
//  - base './' para funcionar bajo /FERRETERIA-MONTEMART/ (con HashRouter)
// Archivos de la copia local (PostgreSQL en WebAssembly, ~16 MB, y las migraciones): solo los
// guardan las computadoras que activaron el trabajo sin internet, no todos los visitantes.
const copia = (f: string) => /(^|\/)(pglite|initdb|pgcrypto)[^/]*\.(wasm|data|gz|js)$/.test(f) || /(^|\/)worker-[^/]*\.js$/.test(f) || /(^|\/)\d{14}_[^/]*\.js$/.test(f)
// Genera sw.js con la lista de archivos de esta compilación (sistema disponible sin internet).
function serviceWorker(): Plugin {
  let outDir = ''
  let files: string[] = []
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
  return {
    name: 'montemart-sw',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir },
    generateBundle(_o, bundle) { files = Object.keys(bundle) },
    closeBundle() {
      const pub = walk(r('./public')).map((p) => relative(r('./public'), p).split('\\').join('/'))
      const list = [...new Set(['index.html', ...files, ...pub])].filter((f) => !f.endsWith('.map')).sort()
      const version = createHash('sha256').update(list.join('\n')).digest('hex').slice(0, 12)
      const sw = readFileSync(r('./scripts/sw-template.js'), 'utf8')
        .replace('__VERSION__', version)
        .replace('__FILES__', JSON.stringify(list.filter((f) => !copia(f)).map((f) => './' + f)))
        .replace('__COPIA__', JSON.stringify(list.filter(copia).map((f) => './' + f)))
      writeFileSync(join(outDir, 'sw.js'), sw)
      writeFileSync(join(outDir, 'version.json'), JSON.stringify({ version }))
    },
  }
}

export default defineConfig({
  root: r('./src'),
  publicDir: r('./public'),
  base: './',
  envDir: r('.'),
  plugins: [react(), tailwindcss(), serviceWorker()],
  resolve: { alias: { '@': r('./src') } },
  // PGlite (copia local, src/modules/local) trae su propio WebAssembly: no se preempaqueta.
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  worker: { format: 'es' },
  build: {
    outDir: r('.'),
    emptyOutDir: false,
    assetsDir: 'assets',
    chunkSizeWarningLimit: 800,
  },
  test: { root: r('.'), environment: 'node', include: ['src/**/*.test.ts'] },
} as never)

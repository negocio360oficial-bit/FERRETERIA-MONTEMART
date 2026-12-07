import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))

// GitHub Pages publica la RAÍZ de la rama main. Por eso:
//  - el código fuente (y su index.html de desarrollo) vive en src/
//  - `npm run build` genera el sitio en la raíz del repo: index.html + assets/
//  - base './' para funcionar bajo /FERRETERIA-MONTEMART/ (con HashRouter)
export default defineConfig({
  root: r('./src'),
  publicDir: r('./public'),
  base: './',
  envDir: r('.'),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': r('./src') } },
  build: {
    outDir: r('.'),
    emptyOutDir: false,
    assetsDir: 'assets',
    chunkSizeWarningLimit: 800,
  },
  test: { root: r('.'), environment: 'node', include: ['src/**/*.test.ts'] },
} as never)

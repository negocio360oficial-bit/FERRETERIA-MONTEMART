import { defineConfig } from 'vitest/config'
import { fileURLToPath, URL } from 'node:url'

// Solo para e2e/motor_local.sh (necesita la nube simulada corriendo).
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  test: { root: fileURLToPath(new URL('..', import.meta.url)), environment: 'node', include: ['e2e/motor_local.test.ts'], testTimeout: 600000, hookTimeout: 600000 },
})

// Ayuda para escribir guiones: entra y recorre rutas guardando capturas y etiquetas.
import { grabar } from './harness.mjs'
const rutas = (process.env.RUTAS ?? '/').split(',')
const email = process.env.EMAIL ?? 'admin@ferreteria.demo'
process.env.DRY = '1'
await grabar({ nombre: 'explorar', titulo: '', pasos: [
  { voz: 'login', accion: async (ui) => {
    await ui.page.getByLabel('Correo electrónico').fill(email); await ui.page.getByLabel('Contraseña').fill(ui.PASSWORD)
    await ui.page.getByRole('button', { name: 'Ingresar' }).click(); await ui.page.waitForURL((u) => !u.hash.startsWith('#/login'))
  } },
  ...rutas.map((r) => ({ voz: r, accion: async (ui) => {
    await ui.go(r); await ui.sleep(800)
    const labels = await ui.page.locator('label').allInnerTexts()
    const buttons = await ui.page.getByRole('button').allInnerTexts()
    const heads = await ui.page.locator('h1,h2,h3').allInnerTexts()
    console.log(`\n### ${r}\nTÍTULOS: ${heads.join(' | ')}\nETIQUETAS: ${labels.map((x) => x.replace(/\s+/g, ' ')).join(' | ')}\nBOTONES: ${buttons.map((x) => x.replace(/\s+/g, ' ')).filter(Boolean).join(' | ')}`)
  } })),
] })

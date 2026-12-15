// Pruebas E2E en el navegador contra el backend local (PostgreSQL + PostgREST).
// El sitio se sirve como http://app.local y la API como http://e2e.local; cualquier
// otra dirección se bloquea y hace fallar la prueba (nunca se toca producción).
import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { extname, join } from 'node:path'
import { createRequire } from 'node:module'
import { sign } from './jwt.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const OUT = process.env.E2E_OUT
const SITE = join(OUT, 'site')
const API = 'http://127.0.0.1:3555'
const USERS = {
  'dueno@e2e.local': { id: 'e2e00000-0000-0000-0000-000000000001', name: 'Dueña E2E' },
  'cajero@e2e.local': { id: 'e2e00000-0000-0000-0000-000000000002', name: 'Cajero E2E' },
}
const PASSWORD = 'Prueba-E2E-2026'
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json' }

let failed = 0
const ok = (cond, label) => { if (cond) console.log(`OK: ${label}`); else { failed++; console.log(`FALLO: ${label}`) } }
const sql = (q) => execFileSync('psql', ['-At', '-d', 'erp_e2e', '-c', q], { encoding: 'utf8' }).trim()
const blocked = []

function session(email) {
  const u = USERS[email]
  const token = sign({ sub: u.id, role: 'authenticated', aud: 'authenticated', email })
  const now = Math.floor(Date.now() / 1000)
  return {
    access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: `r.${email}`,
    user: { id: u.id, aud: 'authenticated', role: 'authenticated', email, app_metadata: { provider: 'email' }, user_metadata: { full_name: u.name }, created_at: new Date().toISOString() },
  }
}

async function newPage(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, locale: 'es-NI', timezoneId: 'America/Managua' })
  await ctx.route('**/*', (route) => handle(route).catch((e) => {
    // Al cerrar el contexto pueden quedar peticiones en curso: se descartan.
    if (!/disposed|closed/i.test(String(e?.message))) { failed++; console.log(`FALLO: error del servidor de pruebas: ${e?.message}`) }
  }))
  async function handle(route) {
    const req = route.request()
    const url = new URL(req.url())
    if (url.host === 'app.local') {
      const path = url.pathname === '/' ? '/index.html' : url.pathname
      try { return route.fulfill({ body: await readFile(join(SITE, path)), contentType: TYPES[extname(path)] ?? 'application/octet-stream' }) }
      catch { return route.fulfill({ status: 404, body: 'no encontrado' }) }
    }
    if (url.host === 'e2e.local') {
      if (url.pathname.startsWith('/rest/v1/')) {
        const headers = { ...req.headers() }
        delete headers.host
        const res = await route.fetch({ url: API + url.pathname.slice('/rest/v1'.length) + url.search, headers })
        return route.fulfill({ response: res })
      }
      if (url.pathname === '/auth/v1/token') {
        const grant = url.searchParams.get('grant_type')
        const body = req.postDataJSON() ?? {}
        const email = grant === 'refresh_token' ? String(body.refresh_token).slice(2) : String(body.email)
        if (!USERS[email] || (grant === 'password' && body.password !== PASSWORD)) {
          return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials' }) })
        }
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(session(email)) })
      }
      if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204 })
      if (url.pathname === '/auth/v1/user') {
        const t = (req.headers().authorization ?? '').split('.')[1]
        const email = t ? JSON.parse(Buffer.from(t, 'base64url').toString()).email : null
        return email && USERS[email] ? route.fulfill({ contentType: 'application/json', body: JSON.stringify(session(email).user) }) : route.fulfill({ status: 401, body: '{}' })
      }
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"no disponible en E2E"}' })
    }
    blocked.push(req.url())
    return route.abort()
  }
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { failed++; console.log(`FALLO: error de JavaScript en la página: ${e.message}`) })
  // Imprimir abre el diálogo del sistema: en las pruebas no hace nada.
  await page.addInitScript(() => { window.print = () => {} })
  return { ctx, page }
}

async function login(page, email) {
  await page.goto('http://app.local/index.html#/login')
  await page.getByLabel('Usuario o correo').fill(email)
  await page.getByLabel('Contraseña').fill(PASSWORD)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 15000 })
}

const browser = await chromium.launch()
try {
  // ---------------------------------------------------------------- Cajero
  {
    const { ctx, page } = await newPage(browser)
    await page.goto('http://app.local/index.html#/login')
    await page.getByLabel('Usuario o correo').fill('cajero@e2e.local')
    await page.getByLabel('Contraseña').fill('equivocada')
    await page.getByRole('button', { name: 'Ingresar' }).click()
    await page.getByText(/incorrect|inválid|credenciales/i).first().waitFor({ timeout: 10000 }).then(() => ok(true, 'Contraseña equivocada no entra'), () => ok(false, 'Contraseña equivocada no entra'))

    // La dueña está en el equipo; el turno lo abre el cajero con SU usuario y contraseña.
    await login(page, 'dueno@e2e.local')
    await page.goto('http://app.local/index.html#/pos')
    await page.getByRole('heading', { name: 'Abrir turno de caja' }).or(page.getByText('Abrir turno de caja')).first().waitFor()
    await page.getByLabel('Caja').selectOption({ label: 'CAJA1 · Caja 1' }).catch(async () => {
      const v = await page.getByLabel('Caja').locator('option', { hasText: 'CAJA1' }).getAttribute('value'); await page.getByLabel('Caja').selectOption(v)
    })
    await page.getByLabel('Fondo inicial en córdobas (C$)').fill('500')
    await page.getByLabel('Fondo inicial en dólares (US$)').fill('10')
    await page.getByRole('button', { name: 'Abrir turno' }).click()
    await page.getByText('Escriba el usuario y la contraseña del cajero').waitFor({ timeout: 5000 }).then(() => ok(true, 'Abrir turno exige usuario y contraseña del cajero'), () => ok(false, 'Abrir turno exige usuario y contraseña del cajero'))
    await page.getByLabel('Usuario del cajero').fill('cajero@e2e.local')
    await page.getByLabel('Contraseña del cajero').fill('equivocada')
    await page.getByRole('button', { name: 'Abrir turno' }).click()
    await page.getByText('Usuario o contraseña del cajero incorrectos').waitFor({ timeout: 10000 }).then(() => ok(true, 'Contraseña de cajero equivocada no abre turno'), () => ok(false, 'Contraseña de cajero equivocada no abre turno'))
    ok(sql("select count(*) from public.cash_sessions where status = 'abierto'") === '0', 'Con credenciales equivocadas no se creó ningún turno')
    await page.getByLabel('Contraseña del cajero').fill(PASSWORD)
    await page.getByRole('button', { name: 'Abrir turno' }).click()
    const search = page.getByPlaceholder(/Escanee o escriba/)
    await search.waitFor().catch(async (e) => { await page.screenshot({ path: process.env.E2E_SHOT ?? '/dev/null' }); throw e })
    ok(sql(`select user_id from public.cash_sessions where status = 'abierto'`) === USERS['cajero@e2e.local'].id, 'El turno quedó a nombre del cajero')
    ok(await page.getByText(/cajero@e2e\.local · /).count() > 0, 'El equipo pasó a la sesión del cajero')
    ok(sql("select opening_amount || '/' || opening_usd from public.cash_sessions where status = 'abierto'") === '500.00/10.00', 'Turno abierto con C$ 500 y US$ 10')

    // No se vende sin existencia (hay 2 martillos).
    await search.fill('5*MART'); await search.press('Enter')
    await page.getByText('Martillo de uña').first().waitFor()
    await page.getByLabel('Imprimir al cobrar').uncheck()
    await page.keyboard.press('F12')
    await page.getByRole('button', { name: 'Exacto', exact: true }).click()
    await page.getByRole('button', { name: /Cobrar \(Enter\)/ }).click()
    await page.getByText(/existencia/i).first().waitFor({ timeout: 10000 }).then(() => ok(true, 'Vender 5 con 2 en existencia se rechaza'), () => ok(false, 'Vender 5 con 2 en existencia se rechaza'))
    ok(sql("select count(*) from public.sales where status = 'completada'") === '1', 'No se guardó la venta sin existencia')
    await page.getByRole('button', { name: /Cancelar/ }).click()
    await search.focus(); await page.keyboard.press('F4')

    // IVA opcional: la casilla empieza desmarcada; al marcarla el IVA aparece sin cambiar el total (precio con IVA incluido).
    await search.fill('MART'); await search.press('Enter')
    const total = page.locator('p.text-4xl')
    await page.getByText('C$115.00').first().waitFor()
    const taxBox = page.getByLabel('Cobrar IVA en esta venta')
    ok(!(await taxBox.isChecked()), 'Casilla «Cobrar IVA» desmarcada al iniciar')
    ok((await page.getByText('venta sin IVA').count()) === 1, 'Se indica «venta sin IVA»')
    await taxBox.check()
    await page.getByText('C$15.00').first().waitFor().then(() => ok(true, 'Con IVA: C$ 15.00 de IVA en C$ 115'), () => ok(false, 'Con IVA: C$ 15.00 de IVA en C$ 115'))
    ok((await total.textContent())?.includes('C$115.00'), 'El total sigue en C$ 115.00')
    await page.screenshot({ path: join(OUT, '01-caja-con-iva.png') })

    // Cobro en dólares: US$ 5 a 36.50 = C$ 182.50, cambio C$ 67.50 en córdobas.
    await page.keyboard.press('F12')
    await page.getByText('En dólares:').waitFor()
    ok(await page.getByText('US$3.16').first().isVisible(), 'El cobro muestra el total en dólares (US$ 3.16)')
    await page.getByLabel('Efectivo dólares').fill('5')
    await page.getByText('= C$182.50').waitFor().then(() => ok(true, 'US$ 5 se ven como C$ 182.50'), () => ok(false, 'US$ 5 se ven como C$ 182.50'))
    ok(await page.getByText('El cambio se entrega en córdobas: C$67.50').isVisible(), 'Cambio C$ 67.50 en córdobas')
    await page.screenshot({ path: join(OUT, '02-cobro-dolares.png') })
    await page.getByRole('button', { name: /Cobrar \(Enter\)/ }).click()
    await page.getByText(/Venta .* registrada/).waitFor({ timeout: 10000 })
    ok(sql("select sp.currency || '/' || sp.foreign_amount || '/' || sp.exchange_rate || '/' || sp.amount || '/' || s.change_amount || '/' || s.tax_total from public.sale_payments sp join public.sales s on s.id = sp.sale_id where s.status = 'completada' order by s.created_at desc limit 1")
      === 'USD/5.00/36.5000/182.50/67.50/15.00', 'Venta guardada: US$ 5 × 36.50 = C$ 182.50, cambio C$ 67.50, IVA C$ 15')
    ok(sql('select quantity from public.inventory_stock where product_id = (select id from public.products where code = \'MART\')') === '1.000', 'Existencia del martillo baja a 1')

    // Crédito bloqueado por factura vencida.
    await search.fill('MART'); await search.press('Enter')
    await page.getByText('Martillo de uña').first().waitFor()
    await page.keyboard.press('F6')
    await page.getByPlaceholder('Nombre, código, RUC o teléfono…').fill('Constructora')
    await page.getByRole('button', { name: /Constructora Prueba/ }).click()
    await page.keyboard.press('F12')
    await page.getByText(/Cliente con facturas vencidas/).waitFor({ timeout: 10000 }).then(() => ok(true, 'El cobro avisa que el cliente tiene facturas vencidas'), () => ok(false, 'El cobro avisa que el cliente tiene facturas vencidas'))
    await page.getByRole('button', { name: 'Todo a crédito' }).click()
    await page.getByRole('button', { name: /Cobrar \(Enter\)/ }).click()
    await page.getByText(/facturas vencidas por C\$/).first().waitFor({ timeout: 10000 }).then(() => ok(true, 'El servidor niega el crédito al cliente con vencidos'), () => ok(false, 'El servidor niega el crédito al cliente con vencidos'))
    ok(sql("select count(*) from public.audit_logs where action = 'cliente_con_vencidos'") === '1', 'El intento queda en la bitácora')
    await page.getByRole('button', { name: /Cancelar/ }).click()

    // El cajero no entra a Configuración.
    await page.goto('http://app.local/index.html#/configuracion')
    await page.waitForTimeout(800)
    ok((await page.getByText('¿Cuándo se cobra el IVA?').count()) === 0, 'El cajero no ve la configuración')

    // Corte en dos monedas.
    await page.goto('http://app.local/index.html#/caja/corte')
    await page.getByText('Dólares esperados').waitFor()
    const cut = await page.locator('main').innerText()
    ok(/Córdobas esperados\s*C\$432\.50/.test(cut) && /Cambio entregado \(en córdobas\)\s*-C\$67\.50/.test(cut), 'Córdobas esperados: 500 − 67.50 de cambio = C$ 432.50')
    ok(/Dólares esperados\s*US\$15\.00/.test(cut), 'Dólares esperados: 10 + 5 = US$ 15.00')
    await page.getByLabel('Córdobas contados (C$)').fill('432.50')
    await page.getByLabel('Dólares contados (US$)').fill('15')
    await page.screenshot({ path: join(OUT, '03-corte-dos-monedas.png') })
    await page.getByRole('button', { name: 'Cerrar turno' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar turno' }).click()
    await page.getByText(/Turno \d+ cerrado/).waitFor({ timeout: 10000 })
    ok(sql("select difference || '/' || difference_usd from public.cash_sessions order by number desc limit 1") === '0.00/0.00', 'Corte cuadrado en córdobas y en dólares')
    await ctx.close()
  }

  // ---------------------------------------------------------------- Dueña
  {
    const { ctx, page } = await newPage(browser)
    await login(page, 'dueno@e2e.local')
    await page.goto('http://app.local/index.html#/configuracion')
    await page.getByText('¿Cuándo se cobra el IVA?').waitFor()
    await page.getByLabel('Nuevo tipo de cambio').fill('36.62')
    await page.getByRole('button', { name: 'Actualizar' }).click()
    await page.getByText('C$ 36.6200 por US$1').waitFor({ timeout: 10000 }).then(() => ok(true, 'La dueña actualiza el tipo de cambio'), () => ok(false, 'La dueña actualiza el tipo de cambio'))
    await page.getByLabel('¿Cuándo se cobra el IVA?').selectOption('siempre')
    await page.getByLabel('Días de crédito para clientes nuevos').fill('15')
    await page.getByRole('button', { name: 'Guardar configuración' }).click()
    await page.getByText('Configuración guardada').waitFor({ timeout: 10000 })
    ok(sql("select tax_mode || '/' || credit_default_days || '/' || usd_rate from public.company_settings") === 'siempre/15/36.6200', 'Configuración guardada: IVA siempre, 15 días de crédito, T/C 36.62')
    ok((await page.getByText('Permitir existencias negativas').count()) === 0, 'Ya no existe la opción de vender sin existencia')
    await page.screenshot({ path: join(OUT, '04-configuracion.png'), fullPage: true })
    // Cliente nuevo propone los días de crédito configurados.
    await page.goto('http://app.local/index.html#/clientes')
    await page.getByRole('button', { name: 'Nuevo cliente' }).click()
    ok(await page.getByLabel('Días de crédito').inputValue() === '15', 'Cliente nuevo propone 15 días de crédito')
    await ctx.close()
  }
} finally {
  await browser.close()
}
ok(blocked.length === 0, `Ninguna petición salió del entorno de pruebas${blocked.length ? ': ' + blocked.slice(0, 3).join(', ') : ''}`)
if (failed) { console.log(`${failed} PRUEBAS E2E FALLARON`); process.exit(1) }
console.log('PRUEBAS E2E EN NAVEGADOR PASARON')

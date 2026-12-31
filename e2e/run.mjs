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
// Espera (hasta 5 s) a que un elemento muestre el texto esperado: el contador se actualiza después de guardar.
async function waitOkText(locator, text, label) {
  for (let i = 0; i < 25; i++) {
    if ((await locator.textContent().catch(() => null)) === text) return ok(true, label)
    await new Promise((r) => setTimeout(r, 200))
  }
  ok(false, label)
}
const blocked = []
// Simula que se cae el internet: el sitio sigue disponible (como desde la caché del navegador) pero el servidor no responde.
const net = { cut: false }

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
      if (net.cut) return route.abort('internetdisconnected')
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
    // Servidor de la tienda simulado (dirección de la red del local informada a la nube).
    if (url.host === '192.168.50.10:8090') return route.fulfill({ contentType: 'text/html', body: '<h1>Servidor de la tienda (simulado)</h1>' })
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
    await page.waitForTimeout(1500)
    ok(sql("select count(*) from public.audit_logs where action = 'inicio_sesion'") !== '0', 'El inicio de sesión queda en la bitácora')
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
    // Enter dos veces seguidas (o tecla apretada): una sola petición, una sola venta, un solo ticket.
    let cobros = 0
    const contarCobros = (r) => { if (r.url().includes('/rpc/create_sale')) cobros++ }
    page.on('request', contarCobros)
    await page.getByLabel('Efectivo dólares').press('Enter')
    await page.keyboard.press('Enter')
    await page.getByText(/Venta .* registrada/).first().waitFor({ timeout: 10000 })
    await page.waitForTimeout(800)
    page.off('request', contarCobros)
    ok(cobros === 1, `Enter dos veces al cobrar manda una sola venta (${cobros} peticiones)`)
    ok(sql("select count(*) from public.sales where status = 'completada'") === '2', 'Enter dos veces al cobrar guarda una sola venta')
    ok((await page.getByText(/Venta .* registrada/).count()) === 1, 'Enter dos veces al cobrar avisa una sola vez')
    ok(sql("select sp.currency || '/' || sp.foreign_amount || '/' || sp.exchange_rate || '/' || sp.amount || '/' || s.change_amount || '/' || s.tax_total from public.sale_payments sp join public.sales s on s.id = sp.sale_id where s.status = 'completada' order by s.created_at desc limit 1")
      === 'USD/5.00/36.5000/182.50/67.50/15.00', 'Venta guardada: US$ 5 × 36.50 = C$ 182.50, cambio C$ 67.50, IVA C$ 15')
    ok(sql('select quantity from public.inventory_stock where product_id = (select id from public.products where code = \'MART\')') === '1.000', 'Existencia del martillo baja a 1')
    // El ticket lleva el logo ya incrustado: no depende de que la red responda a tiempo.
    await page.getByRole('button', { name: /Imprimir último/ }).click()
    await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some((f) => f.contentDocument?.images[0]?.src.startsWith('data:image/svg+xml')), null, { timeout: 10000 })
      .then(() => ok(true, 'El ticket de venta lleva el logo incrustado'), () => ok(false, 'El ticket de venta lleva el logo incrustado'))

    // Entrada y salida de efectivo con Enter dos veces: se registran una sola vez (no descuadran el corte).
    for (const [tecla, tipo] of [['F9', 'Entrada'], ['F10', 'Salida']]) {
      await search.focus(); await page.keyboard.press(tecla)
      await page.getByRole('dialog', { name: `${tipo} de efectivo` }).waitFor()
      await page.getByLabel('Monto', { exact: true }).fill('50')
      const motivo = page.getByLabel('Motivo')
      await motivo.fill(`Prueba de Enter doble (${tipo.toLowerCase()})`)
      await motivo.press('Enter'); await page.keyboard.press('Enter')
      await page.getByText(`${tipo} de efectivo registrada`).first().waitFor({ timeout: 10000 })
      await page.waitForTimeout(800)
      ok(sql(`select count(*) from public.cash_movements where type = '${tipo.toLowerCase()}' and reason like 'Prueba de Enter doble%'`) === '1', `${tipo} de efectivo con Enter dos veces se registra una sola vez`)
    }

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

    // Abono desde el punto de venta (F7): sin salir de la caja (la venta en curso sigue), el efectivo entra al turno del cajero.
    await search.focus(); await page.keyboard.press('F7')
    const credito = page.getByRole('dialog', { name: 'Clientes a crédito' })
    await credito.waitFor()
    await credito.getByPlaceholder('Buscar cliente, código o teléfono…').fill('Constru')
    await credito.getByRole('button', { name: 'Estado de cuenta' }).click()
    const cuenta = page.getByRole('dialog', { name: 'Estado de cuenta · Constructora Prueba' })
    await cuenta.getByText('Sin abonos registrados').waitFor().then(() => ok(true, 'F7 abre el estado de cuenta del cliente en la caja'), () => ok(false, 'F7 abre el estado de cuenta del cliente en la caja'))
    await cuenta.getByRole('button', { name: 'Registrar abono' }).click()
    const ab = page.getByRole('dialog', { name: 'Abono de Constructora Prueba' })
    await ab.getByLabel('Monto').fill('50')
    await ab.getByText('Imprimir recibo').click()
    await ab.getByLabel('Monto').press('Enter'); await page.keyboard.press('Enter')
    await page.getByText(/Abono .* registrado/).first().waitFor({ timeout: 10000 })
    await cuenta.getByText('C$50.00').first().waitFor({ timeout: 10000 }).then(() => ok(true, 'Tras el abono vuelve al estado de cuenta con el abono en el historial'), () => ok(false, 'Tras el abono vuelve al estado de cuenta con el abono en el historial'))
    ok(sql(`select count(*) || '/' || bool_and(p.session_id = s.id) from public.customer_payments p, public.cash_sessions s where s.status = 'abierto' and p.status = 'aplicado'`) === '1/true',
      'El abono (Enter dos veces) se registra una vez y en el turno abierto del cajero')
    await page.keyboard.press('Escape')
    await page.getByRole('dialog', { name: 'Clientes a crédito' }).waitFor()
    await page.keyboard.press('Escape')
    ok((await page.getByText('Martillo de uña').count()) > 0, 'Al cerrar, la venta en curso sigue en la caja')
    await search.focus(); await page.keyboard.press('F4')

    // El cajero no entra a Configuración.
    await page.goto('http://app.local/index.html#/configuracion')
    await page.waitForTimeout(800)
    ok((await page.getByText('¿Cuándo se cobra el IVA?').count()) === 0, 'El cajero no ve la configuración')

    // Corte en dos monedas.
    await page.goto('http://app.local/index.html#/caja/corte')
    await page.getByText('Dólares esperados').waitFor()
    const cut = await page.locator('main').innerText()
    ok(/Córdobas esperados\s*C\$482\.50/.test(cut) && /Cambio entregado \(en córdobas\)\s*-C\$67\.50/.test(cut) && /Abonos de clientes \(efectivo\)\s*C\$50\.00/.test(cut),
      'Córdobas esperados: 500 − 67.50 de cambio + 50 de abono = C$ 482.50')
    ok(/Dólares esperados\s*US\$15\.00/.test(cut), 'Dólares esperados: 10 + 5 = US$ 15.00')
    await page.getByLabel('Córdobas contados (C$)').fill('482.50')
    await page.getByLabel('Dólares contados (US$)').fill('15')
    await page.screenshot({ path: join(OUT, '03-corte-dos-monedas.png') })
    await page.getByRole('button', { name: 'Cerrar turno' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar turno' }).click()
    await page.getByText(/Turno \d+ cerrado/).waitFor({ timeout: 10000 })
    ok(sql("select difference || '/' || difference_usd from public.cash_sessions order by number desc limit 1") === '0.00/0.00', 'Corte cuadrado en córdobas y en dólares')
    await ctx.close()
  }

  // ---------------------------------------------------------------- Sin conexión
  {
    const { ctx, page } = await newPage(browser)
    await login(page, 'dueno@e2e.local')
    await page.goto('http://app.local/index.html#/pos')
    const caja = page.getByLabel('Caja')
    await caja.waitFor()
    await caja.selectOption(await caja.locator('option', { hasText: 'CAJA2' }).getAttribute('value'))
    await page.getByLabel('Fondo inicial en córdobas (C$)').fill('100')
    await page.getByLabel('Fondo inicial en dólares (US$)').fill('0')
    await page.getByLabel('Usuario del cajero').fill('cajero@e2e.local')
    await page.getByLabel('Contraseña del cajero').fill(PASSWORD)
    await page.getByRole('button', { name: 'Abrir turno' }).click()
    await page.getByText('Lista para vender sin internet').waitFor({ timeout: 15000 })
      .then(() => ok(true, 'El POS deja lista la copia para vender sin internet'), () => ok(false, 'El POS deja lista la copia para vender sin internet'))

    // Se cae el internet: al buscar, el sistema lo detecta y pasa solo al modo sin conexión.
    net.cut = true
    const search = page.getByPlaceholder(/Escanee o escriba/).first()
    await search.fill('MART'); await search.press('Enter')
    await page.getByText('SIN CONEXIÓN · Ventas de contado').waitFor({ timeout: 15000 })
      .then(() => ok(true, 'Sin internet el sistema pasa solo al modo sin conexión'), () => ok(false, 'Sin internet el sistema pasa solo al modo sin conexión'))
    const off = page.getByLabel('Buscar producto')
    await off.fill('2*MART'); await off.press('Enter')
    await page.getByText(/Sin existencia suficiente de MART en esta computadora: quedan 1/).waitFor({ timeout: 5000 })
      .then(() => ok(true, 'Sin conexión no deja vender más de lo que hay en la copia'), () => ok(false, 'Sin conexión no deja vender más de lo que hay en la copia'))
    await off.fill('MART'); await off.press('Enter')
    await page.getByRole('button', { name: 'COBRAR' }).click()
    await page.getByRole('button', { name: 'Exacto' }).click()
    // Enter dos veces seguidas: una sola venta y un solo número provisional.
    await page.getByRole('dialog').getByRole('button', { name: 'Exacto' }).press('Enter')
    await page.keyboard.press('Enter')
    const prov = await page.getByText(/Venta guardada: SC-CAJA2-\d+/).textContent({ timeout: 10000 }).catch(() => null)
    ok(!!prov, `La venta se guarda con número provisional (${prov ?? 'ninguno'})`)
    await waitOkText(page.getByLabel('Ventas pendientes de enviar'), '1', 'Queda 1 venta pendiente de enviar')
    ok(sql("select count(*) from public.offline_sales") === '0', 'Mientras no hay internet, nada llega al servidor')

    // Mientras tanto, otra computadora vendió el último martillo.
    sql("update public.inventory_stock set quantity = 0 where product_id = (select id from public.products where code = 'MART')")

    // Vuelve el internet: la venta se envía sola, se acepta y queda el aviso de faltante.
    net.cut = false
    await page.getByRole('button', { name: 'Revisar conexión' }).click()
    await page.getByText('Volvió el internet').waitFor({ timeout: 20000 })
      .then(() => ok(true, 'El sistema detecta que volvió el internet'), () => ok(false, 'El sistema detecta que volvió el internet'))
    await page.waitForFunction(() => document.querySelector('[aria-label="Ventas pendientes de enviar"]')?.textContent === '0', null, { timeout: 20000 })
      .then(() => ok(true, 'La venta pendiente se envió sola'), () => ok(false, 'La venta pendiente se envió sola'))
    ok(sql("select o.status || '/' || (o.warnings->0->>'tipo') || '/' || s.offline_number || '/' || s.total from public.offline_sales o join public.sales s on s.id = o.sale_id")
      === `registrada/faltante/${prov?.replace('Venta guardada: ', '')}/115.00`, 'El servidor la registra como venta real con aviso de faltante')
    ok(sql("select quantity from public.inventory_stock where product_id = (select id from public.products where code = 'MART')") === '0.000', 'La existencia no queda negativa')
    await page.getByRole('button', { name: 'Volver al sistema normal' }).click()
    await page.getByText('Lista para vender sin internet').waitFor({ timeout: 15000 })
      .then(() => ok(true, 'Se vuelve al POS normal'), () => ok(false, 'Se vuelve al POS normal'))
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
    // Revisión de la venta sin conexión con faltante.
    await page.goto('http://app.local/index.html#/')
    await page.getByText('1 ventas hechas sin conexión necesitan revisión.').waitFor({ timeout: 10000 })
      .then(() => ok(true, 'El panel avisa de la venta sin conexión por revisar'), () => ok(false, 'El panel avisa de la venta sin conexión por revisar'))
    await page.goto('http://app.local/index.html#/ventas/sin-conexion')
    await page.getByText(/Faltante: Martillo.* vendido 1, había 0/).first().waitFor({ timeout: 10000 })
      .then(() => ok(true, 'La bandeja muestra el faltante'), () => ok(false, 'La bandeja muestra el faltante'))
    await page.getByRole('button', { name: 'Marcar revisada' }).first().click()
    await page.getByLabel('¿Qué se hizo?').fill('Se contó el inventario y se ajustó')
    await page.getByRole('dialog').getByRole('button', { name: 'Marcar revisada' }).click()
    await page.getByText('Marcada como revisada').waitFor({ timeout: 10000 })
    ok(sql("select count(*) from public.offline_sales where reviewed_at is not null") === '1', 'La revisión queda guardada')
    ok(sql("select count(*) from public.audit_logs where action = 'venta_sin_conexion_revisada'") === '1', 'La revisión queda en la bitácora')
    // Totales del inventario al pie del catálogo de productos (los calcula el servidor).
    sql("update public.inventory_stock set quantity = 12 where product_id = (select id from public.products where code = 'MART')")
    await page.goto('http://app.local/index.html#/productos')
    const tot = page.getByRole('region', { name: 'Totales del inventario' })
    await tot.getByText('Ganancia esperada').waitFor({ timeout: 10000 }).catch(() => {})
    const kpi = async (l) => Number((await tot.getByText(l, { exact: true }).locator('xpath=..').innerText()).match(/C\$\s?(-?[\d,]+\.\d{2})/)?.[1].replace(/,/g, ''))
    const [costo, venta, gan] = [await kpi('Costo del inventario'), await kpi('Ventas esperadas'), await kpi('Ganancia esperada')]
    const esperado = sql(`select sum(round(greatest(s.quantity, 0) * coalesce(c.avg_cost, 0), 2)) || '/' || sum(round(greatest(s.quantity, 0) * coalesce(pp.price, 0), 2))
      from public.inventory_stock s left join public.product_costs c on c.product_id = s.product_id
      left join public.product_prices pp on pp.product_id = s.product_id and pp.price_list_id = (select id from public.price_lists where position = 1)`)
    ok(esperado === '720.00/1380.00' && `${costo.toFixed(2)}/${venta.toFixed(2)}` === esperado && Math.abs(venta - costo - gan) < 0.005,
      `El catálogo muestra costo, ventas esperadas y ganancia del inventario (${costo}/${venta}/${gan}, base ${esperado})`)
    await ctx.close()
  }

  // ---------------------------------------------------------------- Sin internet y servidor de la tienda
  {
    // a) La empresa no tiene servidor: la pantalla de ingreso explica qué hacer.
    const { ctx, page } = await newPage(browser)
    await page.goto('http://app.local/index.html#/login')
    net.cut = true
    await page.getByLabel('Usuario o correo').fill('cajero@e2e.local')
    await page.getByLabel('Contraseña').fill(PASSWORD)
    await page.getByRole('button', { name: 'Ingresar' }).click()
    await page.getByTestId('login-sin-internet').getByText(/active «Trabajar sin internet en esta computadora»/).waitFor({ timeout: 20000 })
      .then(() => ok(true, 'Sin internet y sin copia activada, el ingreso explica cómo trabajar sin internet'),
        () => ok(false, 'Sin internet y sin copia activada, el ingreso explica cómo trabajar sin internet'))
    net.cut = false
    await ctx.close()
  }
  {
    // b) La empresa vincula un servidor, que informa su dirección en la red del local.
    sql(`select set_config('request.jwt.claim.sub', '${USERS['dueno@e2e.local'].id}', false);
      select public.sync_report_urls(public.sync_link_claim(public.sync_link_create((select id from public.companies limit 1), 'Servidor E2E')->>'code')->>'token',
        array['http://192.168.50.10:8090'])`)
    const { ctx, page } = await newPage(browser)
    await login(page, 'dueno@e2e.local')
    const enlace = page.getByTestId('abrir-servidor')
    await enlace.waitFor({ timeout: 15000 }).catch(() => undefined)
    ok(await enlace.getAttribute('href').catch(() => null) === 'http://192.168.50.10:8090/', 'Con internet, la nube ofrece abrir el sistema desde el servidor de la tienda')

    // Se cae el internet: la caja pasa al servidor de la tienda.
    net.cut = true
    await page.reload()
    await page.getByText('Sin internet: pasando al servidor de la tienda').waitFor({ timeout: 25000 })
      .then(() => ok(true, 'Sin internet, el sistema ofrece pasar solo al servidor de la tienda'), () => ok(false, 'Sin internet, el sistema ofrece pasar solo al servidor de la tienda'))
    await page.getByRole('button', { name: 'Quedarme aquí' }).click()
    const aviso = page.getByTestId('pantalla-sin-internet').or(page.getByTestId('aviso-sin-internet'))
    await aviso.waitFor({ timeout: 10000 })
      .then(() => ok(true, 'Si se queda en la nube, un aviso explica qué pasa y cómo abrir el servidor (sin quedarse «cargando»)'), () => ok(false, 'Si se queda en la nube, un aviso explica qué pasa y cómo abrir el servidor (sin quedarse «cargando»)'))
    await aviso.getByRole('link', { name: 'Abrir el servidor de la tienda' }).click()
    await page.waitForURL('http://192.168.50.10:8090/', { timeout: 10000 })
      .then(() => ok(true, 'El aviso lleva al servidor de la tienda'), () => ok(false, 'El aviso lleva al servidor de la tienda'))

    // En otra ventana (sin «quedarme aquí»), pasa sola al terminar la cuenta regresiva.
    const p2 = await ctx.newPage()
    await p2.goto('http://app.local/index.html#/')
    await p2.waitForURL('http://192.168.50.10:8090/', { timeout: 40000 })
      .then(() => ok(true, 'Sin internet, la caja pasa sola al servidor de la tienda'), () => ok(false, 'Sin internet, la caja pasa sola al servidor de la tienda'))
    net.cut = false

    // «Abrir siempre desde el servidor en esta computadora».
    const p3 = await ctx.newPage()
    await p3.goto('http://app.local/index.html#/')
    await p3.getByRole('button', { name: 'Quedarme aquí' }).click({ timeout: 25000 }).catch(() => undefined)
    await p3.getByTestId('abrir-servidor').waitFor({ timeout: 15000 }).catch(() => undefined)
    await p3.getByLabel('Abrir siempre desde el servidor en esta computadora').check()
    const p4 = await ctx.newPage()
    await p4.goto('http://app.local/index.html#/')
    await p4.getByText('Abriendo el servidor de la tienda').waitFor({ timeout: 15000 })
      .then(() => ok(true, 'Con «abrir siempre», la computadora abre el servidor de la tienda aunque haya internet'), () => ok(false, 'Con «abrir siempre», la computadora abre el servidor de la tienda aunque haya internet'))
    await ctx.close()
  }
} finally {
  await browser.close()
}
ok(blocked.length === 0, `Ninguna petición salió del entorno de pruebas${blocked.length ? ': ' + blocked.slice(0, 3).join(', ') : ''}`)
if (failed) { console.log(`${failed} PRUEBAS E2E FALLARON`); process.exit(1) }
console.log('PRUEBAS E2E EN NAVEGADOR PASARON')

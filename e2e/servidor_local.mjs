// Servidor de la tienda, de punta a punta en el navegador (ver e2e/servidor_local.sh).
// El navegador solo puede hablar con el servidor de la tienda; la "nube" se apaga
// después de la copia inicial para probar que todo funciona sin ella.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import dgram from 'node:dgram'
import { networkInterfaces } from 'node:os'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const OUT = process.env.E2E_OUT
const BASE = 'http://127.0.0.1:8090'
// Una caja abre el sistema por la red del local (dirección de la principal, no 127.0.0.1).
const IP_LAN = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address
const CAJA = IP_LAN ? `http://${IP_LAN}:8090` : null
const PASSWORD = process.env.E2E_PASSWORD
let failed = 0
const ok = (cond, label) => { if (cond) console.log(`OK: ${label}`); else { failed++; console.log(`FALLO: ${label}`) } }
const waitOk = (p, label) => p.then(() => ok(true, label), () => ok(false, label))

const srvConf = () => JSON.parse(readFileSync(`${OUT}/srv/datos/servidor.json`, 'utf8'))
const localSql = (q) => execFileSync('psql', ['-At', '-h', '127.0.0.1', '-p', '54339', '-U', 'postgres', '-d', 'montemart', '-c', q],
  { encoding: 'utf8', env: { ...process.env, PGPASSWORD: srvConf().pg_password } }).trim()
const nubeSql = (q) => execFileSync('psql', ['-At', '-d', 'erp_nube', '-c', q], { encoding: 'utf8' }).trim()

// Pregunta en la red quién es la computadora principal (como hace el programa en las cajas).
function buscarPrincipal() {
  return new Promise((resolve) => {
    const so = dgram.createSocket('udp4')
    const t = setTimeout(() => { so.close(); resolve(null) }, 1500)
    so.on('message', (m, r) => { clearTimeout(t); so.close(); resolve({ ...JSON.parse(m.toString()), ip: r.address }) })
    so.send('MONTEMART?', 18089, '127.0.0.1')
  })
}
let srv
let nubePid = Number(process.env.NUBE_PID)
async function startServer() {
  srv = spawn('su', ['postgres', '-c', process.env.SRV_CMD], { stdio: ['ignore', 'ignore', 'pipe'], detached: true })
  srv.stderr.on('data', (d) => process.env.E2E_VERBOSE && process.stderr.write(d))
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`${BASE}/auth/v1/health`); if (r.ok) return } catch { /* aún no */ }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error('El servidor de la tienda no arrancó')
}
async function stopServer() {
  execFileSync('pkill', ['-INT', '-f', `montemart-servidor -datos ${OUT}`])
  for (let i = 0; i < 60; i++) {
    try { await fetch(`${BASE}/auth/v1/health`) } catch { await new Promise((r) => setTimeout(r, 1500)); return }
    await new Promise((r) => setTimeout(r, 500))
  }
}

const blocked = []
async function newPage(browser, { sinRed = false, base = BASE } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  // Como Windows sin red (Wi-Fi apagado): el navegador dice «offline», pero el servidor de la tienda responde.
  if (sinRed) await ctx.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false })
  })
  await ctx.route('**/*', (route) => {
    const u = route.request().url()
    if (u.startsWith(base)) return route.continue()
    blocked.push(u)
    return route.abort()
  })
  const page = await ctx.newPage()
  page.on('dialog', (d) => d.accept())
  return { ctx, page }
}
async function login(page, user, pw = PASSWORD, base = BASE) {
  await page.goto(`${base}/#/login`)
  await page.getByLabel('Usuario o correo').fill(user)
  await page.getByLabel('Contraseña').fill(pw)
  await page.getByRole('button', { name: 'Ingresar' }).click()
}

await startServer()
const browser = await chromium.launch()
try {
  // ------------------------------------------------ vinculación y copia inicial
  {
    const { ctx, page } = await newPage(browser)
    await page.goto(`${BASE}/`)
    ok(page.url().endsWith('/servidor/'), 'Sin vincular, el servidor muestra su página de instalación')
    ok(await buscarPrincipal() === null, 'Sin configurar, no se anuncia en la red a las cajas')
    // Un código equivocado (vinculación de respaldo, por código) se rechaza.
    const rc = await fetch(`${BASE}/servidor/api/vincular`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: 'ZZZZZ-ZZZZZ' }) }).then((x) => x.json())
    ok(rc.ok === false && /no válido o vencido/.test(rc.message), 'Un código de vinculación equivocado se rechaza')
    await waitOk(page.getByText('Primera configuración').first().waitFor({ timeout: 10000 }), 'Sin configurar, el programa pide la primera configuración')
    // Una cajera no puede convertir su computadora en la principal.
    await page.getByLabel('Usuario o correo').fill('cajero@e2e.local')
    await page.getByLabel('Contraseña').fill(PASSWORD)
    await page.getByRole('button', { name: 'Entrar y configurar' }).click()
    await waitOk(page.getByText(/Solo la dueña o un administrador/).first().waitFor({ timeout: 15000 }), 'Un usuario sin permiso no puede configurar la principal')
    // Contraseña equivocada.
    await page.getByLabel('Usuario o correo').fill('dueno@e2e.local')
    await page.getByLabel('Contraseña').fill('equivocada')
    await page.getByRole('button', { name: 'Entrar y configurar' }).click()
    await waitOk(page.getByText('Usuario o contraseña incorrectos').first().waitFor({ timeout: 15000 }), 'Con la contraseña equivocada no se configura')
    ok(nubeSql('select count(*) from app.sync_nodes where status = \'activo\'') === '0', 'Los intentos fallidos no vinculan nada en la nube')
    // Sin internet: queda esperando y se configura sola cuando vuelve.
    process.kill(nubePid)
    await new Promise((r) => setTimeout(r, 500))
    await page.getByLabel('Contraseña').fill(PASSWORD)
    await page.getByRole('button', { name: 'Entrar y configurar' }).click()
    await waitOk(page.getByText(/Sin internet\. En cuanto vuelva la conexión/).first().waitFor({ timeout: 15000 }), 'Sin internet, la configuración queda esperando la conexión')
    ok(!JSON.stringify(srvConf()).includes(PASSWORD), 'La contraseña no se guarda en el disco mientras espera')
    await new Promise((r) => setTimeout(r, 3000))
    nubePid = spawn('node', ['e2e/nube_proxy.cjs'], { stdio: 'ignore' }).pid
    await waitOk(page.waitForURL((u) => !u.pathname.startsWith('/servidor'), { timeout: 90000 }), 'Al volver el internet se configura sola y abre el sistema')
    const est = await fetch(`${BASE}/servidor/api/estado`).then((x) => x.json())
    const anuncio = await buscarPrincipal()
    ok(anuncio?.puerto === 8090 && anuncio?.empresa === 'Ferretería E2E' && anuncio?.nodo_id === srvConf().nodo_id, `Las cajas la encuentran en la red (${JSON.stringify(anuncio)})`)
    // El programa de las cajas (lanzador) encuentra la principal con la misma búsqueda.
    const lz = JSON.parse(execFileSync('servidor/dist/montemart-lanzador', ['-buscar', '-puerto', '18089', '-destino', '127.0.0.1'], { encoding: 'utf8' }))
    ok(lz.url === 'http://127.0.0.1:8090/' && lz.nodo_id === srvConf().nodo_id, `El programa de la caja encuentra la principal sin escribir direcciones (${lz.url})`)
    ok(est.vinculado && est.copia_inicial && est.empresa === 'Ferretería E2E', `Quedó como la principal de la empresa (${est.empresa} · ${est.nodo})`)
    ok(localSql('select count(*) from public.products') === nubeSql('select count(*) from public.products'), 'Los productos quedaron copiados')
    ok(localSql('select count(*) from public.sales') === nubeSql('select count(*) from public.sales'), 'Las ventas quedaron copiadas')
    ok(localSql('select count(*) from auth.users') === '2', 'Las cuentas de la empresa quedaron copiadas')
    ok(localSql("select count(*) from public.audit_logs") === nubeSql("select count(*) from public.audit_logs where company_id = (select id from public.companies limit 1)"), 'La bitácora quedó copiada')
    ok(nubeSql("select count(*) from public.audit_logs where action = 'servidor_local_vinculado'") === '1', 'La nube registra la vinculación')
    await ctx.close()
  }
  // Fotos: la que ya estaba en la nube baja a la tienda.
  const fotoNube = nubeSql("select image_url from public.products where code = 'MART'")
  {
    let llego = false
    for (let i = 0; i < 30 && !llego; i++) {
      llego = existsSync(`${OUT}/srv/datos/imagenes/${fotoNube}`)
      if (!llego) await new Promise((r) => setTimeout(r, 500))
    }
    const servida = await fetch(`${BASE}/storage/v1/object/public/product-images/${fotoNube}`).then(async (r) => (r.ok ? Buffer.from(await r.arrayBuffer()) : null))
    ok(llego && servida?.equals(readFileSync(`${OUT}/nube_storage/${fotoNube}`)), 'La foto de producto que estaba en la nube se copió a la tienda y se ve igual')
  }

  // ------------------------------------------------ se apaga la nube
  process.kill(nubePid)
  await new Promise((r) => setTimeout(r, 500))
  let nubeCaida = false
  try { await fetch('http://127.0.0.1:3557/rest/v1/') } catch { nubeCaida = true }
  ok(nubeCaida, 'La nube está apagada (sin internet)')

  // Sin internet se puede entrar hasta 7 días desde la última vez que la computadora se puso al día.
  {
    const real = localSql('select ultimo_ok from local_srv.sync_estado')
    localSql("update local_srv.sync_estado set ultimo_ok = now() - interval '8 days'")
    const r = await fetch(`${BASE}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dueno@e2e.local', password: PASSWORD }) }).then((x) => x.json())
    ok(r.error_code === 'sin_internet_7_dias' && !r.access_token, 'Con más de 7 días sin internet no se inicia sesión')
    const p1 = await newPage(browser, { sinRed: true })
    await login(p1.page, 'dueno@e2e.local')
    await waitOk(p1.page.getByText(/más de 7 días sin conectarse a internet/).first().waitFor({ timeout: 10000 }), 'La pantalla de entrada explica que hay que conectar la computadora un momento')
    await p1.ctx.close()
    localSql("update local_srv.sync_estado set ultimo_ok = now() - interval '6 days'")
    const p2 = await newPage(browser, { sinRed: true })
    await login(p2.page, 'dueno@e2e.local')
    await waitOk(p2.page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 15000 }), 'Con 6 días sin internet todavía se entra')
    await waitOk(p2.page.getByTestId('aviso-limite-sin-internet').waitFor({ timeout: 10000 }), 'Y se avisa que falta poco para tener que conectarla')
    await p2.ctx.close()
    localSql(`update local_srv.sync_estado set ultimo_ok = '${real}'`)
  }

  {
    const { ctx, page } = await newPage(browser, { sinRed: true })
    await login(page, 'cajero@e2e.local', 'equivocada')
    await waitOk(page.getByText(/incorrect|inválid|credenciales/i).first().waitFor({ timeout: 10000 }), 'Sin internet: contraseña equivocada no entra')
    await login(page, 'dueno@e2e.local')
    await waitOk(page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 15000 }), 'Sin internet: se entra con el mismo correo y contraseña')
    await waitOk(page.getByText('Servidor de la tienda', { exact: true }).first().waitFor({ timeout: 10000 }), 'El pie indica que trabaja con el servidor de la tienda')
    await page.waitForTimeout(1500)
    ok(Number(localSql("select count(*) from public.audit_logs where action = 'inicio_sesion' and id >= 1000000000000")) >= 1, 'El inicio de sesión queda en la bitácora local (numeración local)')
    await page.evaluate(() => dispatchEvent(new Event('offline')))
    await page.waitForTimeout(1500)
    ok(await page.getByTestId('aviso-sin-internet').count() === 0, 'Aunque Windows diga «sin red», no dice que el servidor de la tienda no responde')
    // Cerrar sesión y volver a entrar: entra a su empresa (nunca «Registre su empresa»).
    await page.getByRole('button', { name: 'Cerrar sesión' }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar sesión' }).click()
    await page.getByLabel('Usuario o correo').waitFor({ timeout: 10000 })
    // Se corta la red con el sistema abierto: Windows avisa «offline» a la ventana.
    await page.evaluate(() => dispatchEvent(new Event('offline')))
    await page.waitForTimeout(500)
    await page.getByLabel('Usuario o correo').fill('dueno@e2e.local')
    await page.getByLabel('Contraseña').fill(PASSWORD)
    await page.getByRole('button', { name: 'Ingresar' }).click()
    await waitOk(page.getByText('Servidor de la tienda', { exact: true }).first().waitFor({ timeout: 15000 }), 'Sin red: al cerrar sesión y volver a entrar, entra a su empresa')
    ok(await page.getByText('Registre su empresa').count() === 0, 'Nunca ofrece registrar una empresa nueva')

    // Abrir turno con usuario y contraseña del cajero, sin internet.
    await page.goto(`${BASE}/#/pos`)
    await page.getByText('Abrir turno de caja').first().waitFor({ timeout: 15000 })
    const v = await page.getByLabel('Caja').locator('option', { hasText: 'CAJA1' }).getAttribute('value')
    await page.getByLabel('Caja').selectOption(v)
    await page.getByLabel('Fondo inicial en córdobas (C$)').fill('300')
    await page.getByRole('button', { name: 'Abrir turno' }).click()
    await page.getByLabel('Usuario del cajero').fill('cajero@e2e.local')
    await page.getByLabel('Contraseña del cajero').fill(PASSWORD)
    await page.getByRole('button', { name: 'Abrir turno' }).click()
    const search = page.getByPlaceholder(/Escanee o escriba/)
    await waitOk(search.waitFor({ timeout: 15000 }), 'Sin internet: el cajero abre turno con su contraseña')
    ok(localSql("select count(*) from public.cash_sessions where status = 'abierto' and user_id = 'e2e00000-0000-0000-0000-000000000002'") === '1', 'El turno quedó a nombre del cajero')

    // Venta normal: numeración sigue la de la nube y descuenta inventario.
    const before = Number(localSql("select quantity from public.inventory_stock where product_id = (select id from public.products where code = 'MART')"))
    const lastNum = localSql("select max(number) from public.sales")
    await search.fill('MART'); await search.press('Enter')
    await page.getByText('Martillo de uña').first().waitFor()
    await page.getByLabel('Imprimir al cobrar').uncheck()
    await page.keyboard.press('F12')
    await page.getByRole('button', { name: 'Exacto', exact: true }).click()
    await page.getByRole('button', { name: /Cobrar \(Enter\)/ }).click()
    await waitOk(page.getByText(/Venta registrada|Cambio/i).first().waitFor({ timeout: 15000 }), 'Sin internet: se cobra una venta')
    await page.waitForTimeout(1000)
    const newNum = localSql("select max(number) from public.sales")
    ok(newNum.startsWith('TA1-') && newNum !== lastNum, `La computadora usa su propia serie, sin chocar con la de la nube (${lastNum} → ${newNum})`)
    ok(Number(localSql("select quantity from public.inventory_stock where product_id = (select id from public.products where code = 'MART')")) === before - 1, 'La venta descontó el inventario')

    // Reglas del servidor siguen activas sin internet: no se vende sin existencia.
    await search.fill('50*MART'); await search.press('Enter')
    await page.getByText('C$5,750.00').first().waitFor()
    await page.getByRole('button', { name: /COBRAR/ }).first().click()
    await page.getByRole('button', { name: 'Exacto', exact: true }).click()
    await page.getByRole('button', { name: /Cobrar \(Enter\)/ }).click()
    await waitOk(page.getByText(/existencia/i).first().waitFor({ timeout: 10000 }), 'Las reglas del sistema siguen: no se vende sin existencia')
    await ctx.close()
  }

  // ------------------------------------------------ caja que sigue vendiendo sin la principal
  // Se va la luz: la principal (y el router) se apagan, la caja (laptop con batería)
  // tiene el turno abierto y sigue cobrando; al volver la principal, las ventas se envían solas.
  if (!CAJA) ok(false, 'No hay dirección de red para simular una caja')
  else {
    const { ctx, page } = await newPage(browser, { base: CAJA })
    await login(page, 'cajero@e2e.local', PASSWORD, CAJA)
    await page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 15000 })
    await page.goto(`${CAJA}/#/pos`)
    await waitOk(page.getByText('Lista para vender sin la principal').waitFor({ timeout: 20000 }), 'En la caja, el POS deja lista la copia para vender sin la principal')
    const ventasAntes = Number(localSql('select count(*) from public.sales'))
    const mart0 = Number(localSql("select quantity from public.inventory_stock where product_id = (select id from public.products where code = 'MART')"))
    await stopServer()
    // Nadie toca el sistema: la caja se da cuenta sola de que la principal no responde.
    await waitOk(page.getByText('SIN CONEXIÓN · Ventas de contado').waitFor({ timeout: 45000 }), 'Apagada la principal, la caja pasa sola a vender con su copia')
    ok(await page.getByText(/cuando vuelva la computadora principal/).count() > 0, 'La caja explica que las ventas se envían cuando vuelva la principal')
    const off = page.getByLabel('Buscar producto')
    await off.fill('MART'); await off.press('Enter')
    await page.getByRole('button', { name: 'COBRAR' }).click()
    await page.getByRole('button', { name: 'Exacto' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Cobrar' }).click()
    const prov = await page.getByText(/Venta guardada: SC-CAJA1-\d+/).textContent({ timeout: 10000 }).catch(() => null)
    ok(!!prov, `Sin la principal la caja cobra y guarda la venta con número provisional (${prov ?? 'ninguno'})`)
    await waitOk(page.waitForFunction(() => document.querySelector('[aria-label="Ventas pendientes de enviar"]')?.textContent === '1', null, { timeout: 5000 }), 'Queda 1 venta guardada en la caja')
    await startServer()
    await waitOk(page.getByText('Volvió la computadora principal').waitFor({ timeout: 45000 }), 'La caja detecta sola que volvió la principal')
    await waitOk(page.waitForFunction(() => document.querySelector('[aria-label="Ventas pendientes de enviar"]')?.textContent === '0', null, { timeout: 30000 }), 'La venta guardada en la caja se envió sola a la principal')
    const numProv = prov?.replace('Venta guardada: ', '')
    ok(localSql(`select o.status || '/' || s.offline_number from public.offline_sales o join public.sales s on s.id = o.sale_id where s.offline_number = '${numProv}'`) === `registrada/${numProv}`,
      'La principal la registra como venta real con su número provisional')
    ok(Number(localSql('select count(*) from public.sales')) === ventasAntes + 1, 'Llegó una sola vez (sin duplicados)')
    ok(Number(localSql("select quantity from public.inventory_stock where product_id = (select id from public.products where code = 'MART')")) === mart0 - 1, 'La venta de la caja descontó el inventario de la principal')
    await page.getByRole('button', { name: 'Volver al sistema normal' }).click()
    await waitOk(page.getByText('Lista para vender sin la principal').waitFor({ timeout: 20000 }), 'La caja vuelve al POS normal')
    await ctx.close()
  }

  // ------------------------------------------------ otros módulos sin internet
  {
    const { ctx, page } = await newPage(browser)
    await login(page, 'dueno@e2e.local')
    await page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 15000 })
    await page.goto(`${BASE}/#/inventario/existencias`)
    await waitOk(page.getByText('Martillo de uña').first().waitFor({ timeout: 15000 }), 'Sin internet: se consulta el inventario')
    await page.goto(`${BASE}/#/clientes`)
    await waitOk(page.getByText('Constructora Prueba').first().waitFor({ timeout: 15000 }), 'Sin internet: se consultan los clientes')
    await page.goto(`${BASE}/#/bitacora`)
    await waitOk(page.getByText(/inicio sesion/i).first().waitFor({ timeout: 15000 }), 'Sin internet: se consulta la bitácora')

    // Crear un usuario sin internet y entrar con él.
    const token = await page.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => x.endsWith('-auth-token'))
      return k ? JSON.parse(localStorage.getItem(k)).access_token : null
    })
    const company = localSql('select id from public.companies limit 1')
    const role = localSql(`select id from public.roles where company_id = '${company}' and code = 'vendedor'`)
    const res = await page.evaluate(async ([t, co, ro]) => {
      const r = await fetch('/functions/v1/admin-users', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
        body: JSON.stringify({ company_id: co, email: 'nuevo@usuarios.montemart.invalid', full_name: 'Vendedor Nuevo', password: 'Nuevo-2026-ok', role_id: ro, all_branches: true, branch_ids: [] }) })
      return r.json()
    }, [token, company, role])
    ok(res.ok === true, 'Sin internet: la dueña crea un usuario')

    // Foto nueva cargada en la tienda sin internet (como lo hace la aplicación).
    const clavo = localSql("select id from public.products where code = 'CLAVO'")
    const fotoTienda = `${company}/${clavo}-tienda.webp`
    const subida = await page.evaluate(async ([t, ruta, prod]) => {
      const b = Uint8Array.from(atob('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA='), (c) => c.charCodeAt(0))
      const cuerpo = new Blob([b, 'tienda'], { type: 'image/webp' })
      const h = { Authorization: `Bearer ${t}`, apikey: window.__MONTEMART_SERVIDOR__.anonKey }
      const up = await fetch(`/storage/v1/object/product-images/${ruta}`, { method: 'POST', headers: { ...h, 'Content-Type': 'image/webp' }, body: cuerpo })
      const rpc = await fetch('/rest/v1/rpc/set_product_image', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_product: prod, p_path: ruta }) })
      return [up.status, (await rpc.json()).ok]
    }, [token, fotoTienda, clavo])
    ok(subida[0] === 200 && subida[1] === true && existsSync(`${OUT}/srv/datos/imagenes/${fotoTienda}`), `Sin internet: se carga la foto de un producto en la tienda (${subida})`)
    await ctx.close()
    const p2 = await newPage(browser)
    await login(p2.page, 'nuevo', 'Nuevo-2026-ok')
    await waitOk(p2.page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 15000 }), 'El usuario nuevo entra con su nombre de usuario')
    // Un vendedor no puede crear usuarios: lo decide la base de datos.
    const t2 = await p2.page.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => x.endsWith('-auth-token'))
      return JSON.parse(localStorage.getItem(k)).access_token
    })
    const res2 = await p2.page.evaluate(async ([t, co, ro]) => {
      const r = await fetch('/functions/v1/admin-users', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
        body: JSON.stringify({ company_id: co, email: 'otro@usuarios.montemart.invalid', full_name: 'Otro', password: 'Otro-2026-ok', role_id: ro, all_branches: true, branch_ids: [] }) })
      return r.json()
    }, [t2, company, role])
    ok(res2.ok === false, 'Un vendedor no puede crear usuarios en el servidor de la tienda')
    ok(localSql("select count(*) from auth.users where email = 'otro@usuarios.montemart.invalid'") === '0', 'El intento rechazado no dejó una cuenta suelta')
    // Sin token no se lee nada (RLS igual que en la nube).
    const anon = await p2.page.evaluate(async () => (await fetch('/rest/v1/sales?select=id', { headers: { apikey: window.__MONTEMART_SERVIDOR__.anonKey, Authorization: `Bearer ${window.__MONTEMART_SERVIDOR__.anonKey}` } })).json())
    ok(!(Array.isArray(anon) && anon.length > 0), `Sin sesión no se ven ventas (mismas reglas RLS): ${JSON.stringify(anon).slice(0, 120)}`)
    await p2.ctx.close()
  }

  // ------------------------------------------------ protección de los datos de la tienda
  {
    const r = await fetch(`${BASE}/servidor/api/vincular`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: 'AAAAA-AAAAA' }) }).then((x) => x.json())
    ok(r.ok === false && /operaciones propias/.test(r.message), 'Con operaciones de la tienda no se puede volver a copiar encima')
    const st = await fetch(`${BASE}/servidor/api/estado`).then((x) => x.json())
    ok(st.sync?.pendientes > 0 && /conexión/i.test(st.sync?.error ?? ''), `El panel muestra los cambios por enviar y que no hay internet (${st.sync?.pendientes})`)
  }

  // ------------------------------------------------ reinicio de la computadora
  await stopServer()
  await startServer()
  {
    const { ctx, page } = await newPage(browser)
    await login(page, 'nuevo', 'Nuevo-2026-ok')
    await waitOk(page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 15000 }), 'Después de reiniciar, todo sigue (se entra y los datos están)')
    ok(Number(localSql("select count(*) from public.sales")) === Number(nubeSql('select count(*) from public.sales')) + 2, 'Las ventas hechas sin internet (en la principal y en la caja) siguen guardadas')
    await ctx.close()
  }
  // ------------------------------------------------ cambios en la nube mientras la tienda no tiene internet
  nubeSql("update public.products set name = 'Martillo de uña reforzado' where code = 'MART'")
  nubeSql(`update auth.users set encrypted_password = crypt('Desde-la-nube-2026', gen_salt('bf', 10)) where email = 'cajero@e2e.local'`)
  let guard = ''
  try {
    nubeSql("insert into public.cash_movements(company_id) select id from public.companies limit 1")
  } catch (e) { guard = String(e.stderr ?? e.message) }
  ok(/servidor de la tienda/.test(guard), 'Con la tienda activa, la nube no acepta operaciones de caja')

  // ------------------------------------------------ vuelve el internet
  const ventaTienda = localSql("select number || '|' || total from public.sales order by created_at desc limit 1")
  let proxy = spawn('node', ['e2e/nube_proxy.cjs'], { stdio: 'ignore' })
  try {
    const t0 = Date.now()
    let st = null
    while (Date.now() - t0 < 60000) {
      st = await fetch(`${BASE}/servidor/api/estado`).then((x) => x.json()).catch(() => null)
      if (st?.sync && !st.sync.error && st.sync.pendientes === 0 && localSql("select name from public.products where code = 'MART'") === 'Martillo de uña reforzado') break
      await new Promise((r) => setTimeout(r, 1000))
    }
    ok(st?.sync && !st.sync.error && st.sync.pendientes === 0, `Al volver el internet la tienda se pone al día sola (${Math.round((Date.now() - t0) / 1000)} s)`)
    ok(nubeSql(`select number || '|' || total from public.sales where number || '|' || total = '${ventaTienda}'`) === ventaTienda, `La venta hecha sin internet llegó a la nube (${ventaTienda})`)
    ok(nubeSql('select count(*) from public.sales') === localSql('select count(*) from public.sales'), 'La nube y la tienda tienen las mismas ventas')
    ok(nubeSql("select quantity from public.inventory_stock where product_id = (select id from public.products where code = 'MART')")
      === localSql("select quantity from public.inventory_stock where product_id = (select id from public.products where code = 'MART')"), 'El inventario de la nube quedó igual al de la tienda')
    ok(nubeSql("select count(*) from public.cash_sessions where status = 'abierto' and user_id = 'e2e00000-0000-0000-0000-000000000002'") === '1', 'El turno abierto en la tienda se ve en la nube')
    ok(nubeSql('select count(*) from public.audit_logs where id >= 1000000000000') === localSql('select count(*) from public.audit_logs where id >= 1000000000000 and company_id is not null'),
      'La bitácora de la tienda llegó completa a la nube')
    ok(nubeSql("select encrypted_password from auth.users where email = 'nuevo@usuarios.montemart.invalid'") === localSql("select encrypted_password from auth.users where email = 'nuevo@usuarios.montemart.invalid'")
      && nubeSql("select count(*) from public.company_members m join auth.users u on u.id = m.user_id where u.email = 'nuevo@usuarios.montemart.invalid'") === '1',
      'El usuario creado sin internet ya existe en la nube con su contraseña')
    ok(localSql("select name from public.products where code = 'MART'") === 'Martillo de uña reforzado', 'El cambio de catálogo hecho en la nube llegó a la tienda')
    const huella = `select concat_ws('|',
        (select count(*) || ':' || coalesce(sum(total), 0) from public.sales),
        (select count(*) || ':' || coalesce(sum(quantity), 0) from public.sale_items),
        (select count(*) || ':' || coalesce(sum(amount), 0) from public.sale_payments),
        (select count(*) || ':' || coalesce(sum(quantity), 0) from public.inventory_movements),
        (select count(*) || ':' || coalesce(sum(quantity), 0) from public.inventory_stock),
        (select count(*) from public.cash_sessions), (select count(*) from public.cash_movements),
        (select count(*) from public.document_sequences), (select coalesce(sum(next_number), 0) from public.document_sequences))`
    const hn = nubeSql(huella), ht = localSql(huella)
    ok(hn === ht, `Sin descuadres: ventas, pagos, inventario, caja y numeración iguales en la nube y la tienda (${ht})`)
    ok(nubeSql('select lan_urls from app.sync_nodes where status = \'activo\'') === '{http://192.168.50.10:8090}',
      'El servidor informó a la nube su dirección en la red del local (para que las cajas lo encuentren)')
    // Fotos: la cargada en la tienda sube a la nube (función sync-imagen) y la vieja sin uso se borra.
    {
      const fotoTienda = localSql("select image_url from public.products where code = 'CLAVO'")
      const vieja = fotoTienda.replace('-tienda.webp', '-vieja.webp')
      let subio = false
      for (let i = 0; i < 40 && !subio; i++) {
        subio = existsSync(`${OUT}/nube_storage/${fotoTienda}`) && !existsSync(`${OUT}/nube_storage/${vieja}`)
        if (!subio) await new Promise((res) => setTimeout(res, 500))
      }
      ok(subio && readFileSync(`${OUT}/nube_storage/${fotoTienda}`).equals(readFileSync(`${OUT}/srv/datos/imagenes/${fotoTienda}`))
        && nubeSql(`select count(*) from storage.objects where name = '${fotoTienda}'`) === '1'
        && nubeSql("select image_url from public.products where code = 'CLAVO'") === fotoTienda,
        'La foto cargada en la tienda sin internet llegó a la nube')
      ok(nubeSql(`select count(*) from storage.objects where name = '${vieja}'`) === '0', 'La foto vieja del producto que ya nadie usaba se borró de la nube')
      const falsa = await fetch('http://127.0.0.1:3557/functions/v1/sync-imagen', { method: 'POST',
        headers: { 'x-montemart-nodo': 'x'.repeat(64), 'x-montemart-ruta': fotoTienda, 'Content-Type': 'image/webp' }, body: 'RIFF0000WEBP' })
      ok(falsa.status === 401 && readFileSync(`${OUT}/nube_storage/${fotoTienda}`).equals(readFileSync(`${OUT}/srv/datos/imagenes/${fotoTienda}`)),
        'La nube no acepta fotos de quien no tiene el token del servidor')
      const otra = await fetch('http://127.0.0.1:3557/storage/v1/object/product-images/' + fotoTienda, { method: 'POST',
        headers: { Authorization: `Bearer ${process.env.E2E_SERVICE_KEY.replace(/.$/, 'x')}` }, body: 'x' })
      ok(otra.status === 403, 'El depósito simulado exige la clave de servicio (como en Supabase)')
      const st3 = await fetch(`${BASE}/servidor/api/estado`).then((x) => x.json())
      ok(st3.sync?.fotos_pendientes === 0 && st3.sync?.fotos_error === 0, `No quedan fotos por igualar (${st3.sync?.fotos_pendientes}/${st3.sync?.fotos_error})`)
    }
    ok(localSql('select count(*) from local_srv.sync_errores') === '0', `Ningún cambio falló al sincronizar${localSql("select coalesce(string_agg(tabla || ': ' || error, ' / '), '') from local_srv.sync_errores") ? ': ' + localSql("select string_agg(tabla || ': ' || error, ' / ') from local_srv.sync_errores") : ''}`)

    const { ctx, page } = await newPage(browser)
    await login(page, 'cajero@e2e.local', 'Desde-la-nube-2026')
    await waitOk(page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 15000 }), 'La contraseña cambiada en la nube sirve en la tienda')
    await waitOk(page.getByTestId('nube-sync').getByText('Nube: al día').waitFor({ timeout: 30000 }), 'El pie de la tienda indica que está al día con la nube')
    await ctx.close()

    // Con internet: una operación en la tienda llega a la nube en segundos.
    localSql("select 1") // conexión lista
    const antes = Number(nubeSql("select count(*) from public.customers"))
    const p3 = await newPage(browser)
    await login(p3.page, 'dueno@e2e.local')
    await p3.page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 15000 })
    const tok = await p3.page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((x) => x.endsWith('-auth-token')))).access_token)
    const co = localSql('select id from public.companies limit 1')
    const r = await p3.page.evaluate(async ([t, c]) => (await fetch('/rest/v1/customers', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}`, Prefer: 'return=minimal' },
      body: JSON.stringify({ company_id: c, name: 'Cliente creado en la tienda' }) })).status, [tok, co])
    let llego = false
    for (let i = 0; i < 30 && !llego; i++) {
      llego = Number(nubeSql("select count(*) from public.customers")) === antes + 1
      if (!llego) await new Promise((res) => setTimeout(res, 1000))
    }
    ok(r < 300 && llego, `Con internet, un cliente creado en la tienda aparece en la nube (HTTP ${r})`)
    await p3.ctx.close()

    // ------------------------------------------------ etapa 3: respaldo y restauración
    const crearCliente = async (nombre) => {
      const p = await newPage(browser)
      await login(p.page, 'dueno@e2e.local')
      await p.page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 15000 })
      const t = await p.page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((x) => x.endsWith('-auth-token')))).access_token)
      const st = await p.page.evaluate(async ([tk, c, n]) => (await fetch('/rest/v1/customers', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}`, Prefer: 'return=minimal' },
        body: JSON.stringify({ company_id: c, name: n }) })).status, [t, co, nombre])
      await p.ctx.close()
      return st
    }
    const enNube = async (nombre) => {
      for (let i = 0; i < 30; i++) {
        if (nubeSql(`select count(*) from public.customers where name = '${nombre}'`) === '1') return true
        await new Promise((res) => setTimeout(res, 1000))
      }
      return false
    }
    const resp = await fetch(`${BASE}/servidor/api/respaldar`, { method: 'POST' }).then((x) => x.json())
    ok(resp.ok && /^montemart-manual-\d{8}-\d{6}\.dump$/.test(resp.archivo), `Respaldo manual desde la página del servidor (${resp.archivo ?? resp.message})`)
    const est = await fetch(`${BASE}/servidor/api/estado`).then((x) => x.json())
    ok(est.respaldos?.total >= 1 && est.respaldos?.ultimo && !est.respaldos?.error, 'La página del servidor muestra el último respaldo')
    const despues = 'Cliente posterior al respaldo'
    ok(await crearCliente(despues) < 300 && await enNube(despues), 'Un cliente creado después del respaldo llegó a la nube')

    // Se daña la computadora: se restaura el respaldo (sin el cliente nuevo).
    await stopServer()
    const salida = execFileSync('su', ['postgres', '-c',
      `cd ${OUT}/srv && ./montemart-servidor restaurar -datos ${OUT}/srv/datos -pgbin ${process.env.PGBIN ?? '/usr/lib/postgresql/16/bin'} -si ${OUT}/srv/datos/respaldos/${resp.archivo}`],
      { encoding: 'utf8' })
    ok(/Listo/.test(salida), 'Se restauró el respaldo con el comando del servidor')
    ok(readdirSync(`${OUT}/srv/datos/respaldos`).some((f) => f.startsWith('montemart-antes-de-restaurar-')), 'Antes de restaurar se guardó un respaldo de lo que había')
    await startServer()
    const t1 = Date.now()
    let recuperado = false
    while (!recuperado && Date.now() - t1 < 60000) {
      recuperado = localSql(`select count(*) from public.customers where name = '${despues}'`) === '1'
        && localSql('select recuperar from local_srv.sync_estado') === 'f'
      if (!recuperado) await new Promise((res) => setTimeout(res, 1000))
    }
    ok(recuperado, `Después de restaurar, lo que ya estaba en la nube se recuperó solo (${Math.round((Date.now() - t1) / 1000)} s)`)
    ok(nubeSql(`select count(*) from public.customers where name = '${despues}'`) === '1', 'La recuperación no duplicó nada en la nube')
    const otro = 'Cliente después de restaurar'
    const st2 = await crearCliente(otro)
    ok(st2 < 300 && await enNube(otro), `Después de restaurar se sigue trabajando y sincronizando sin choques de numeración (HTTP ${st2})`)
    for (let i = 0; i < 20 && localSql('select count(*) from app.sync_changes where id > (select push_cursor from local_srv.sync_estado)') !== '0'; i++) await new Promise((res) => setTimeout(res, 1000))
    const hn2 = nubeSql(huella), ht2 = localSql(huella)
    ok(hn2 === ht2 && nubeSql('select count(*) from public.customers') === localSql('select count(*) from public.customers')
      && nubeSql('select count(*) from public.audit_logs where id >= 1000000000000') === localSql('select count(*) from public.audit_logs where id >= 1000000000000 and company_id is not null'),
      `Después de restaurar, la nube y la tienda siguen cuadrando (${ht2})`)
    // Página del servidor: respaldo con un clic y copia a otra carpeta (memoria USB).
    {
      const { ctx, page } = await newPage(browser)
      const errores = []
      page.on('pageerror', (e) => errores.push(e.message))
      mkdirSync(`${OUT}/usb`); execFileSync('chown', ['postgres', `${OUT}/usb`])
      await page.goto(`${BASE}/servidor/`)
      await waitOk(page.getByText('Actualizaciones').waitFor({ timeout: 15000 }), 'La página del servidor muestra respaldos y actualizaciones')
      await page.locator('#externa').fill(`${OUT}/usb`)
      await page.locator('#guardar-externa').click()
      await page.getByText('Copia adicional en').waitFor({ timeout: 15000 }).catch(() => {})
      await page.locator('#respaldar').click()
      let copia = false
      for (let i = 0; i < 30 && !copia; i++) {
        copia = existsSync(`${OUT}/usb/MonteMart respaldos`) && readdirSync(`${OUT}/usb/MonteMart respaldos`).some((f) => f.startsWith('montemart-manual-'))
        if (!copia) await new Promise((res) => setTimeout(res, 500))
      }
      ok(copia, 'El botón «Hacer respaldo ahora» respalda y copia a la memoria USB')
      ok(errores.length === 0, `La página del servidor no tiene errores${errores.length ? ': ' + errores.join(' / ') : ''}`)
      await ctx.close()
    }
    ok(localSql('select count(*) from local_srv.sync_errores') === '0', `Ningún error de sincronización tras restaurar${localSql("select coalesce(string_agg(tabla || ': ' || error, ' / '), '') from local_srv.sync_errores") ? ': ' + localSql("select string_agg(tabla || ': ' || error, ' / ') from local_srv.sync_errores") : ''}`)

    // ------------------------------------------------ paso al programa sin servidor (versión 4)
    // El instalador nuevo retira este servidor solo si ya envió todo a la nube.
    {
      const retirar = (espera) => {
        try {
          const out = execFileSync(`${OUT}/srv/montemart-programa`, ['-retirar-servidor', '-datos', `${OUT}/srv/datos`, '-espera', espera], { encoding: 'utf8' })
          return { codigo: 0, out }
        } catch (e) { return { codigo: e.status, out: String(e.stdout) } }
      }
      const nodo = srvConf().nodo_id
      const estadoNodo = () => nubeSql(`select status from app.sync_nodes where id = '${nodo}'`)
      proxy.kill()
      await new Promise((res) => setTimeout(res, 1000))
      const cli = localSql("select id from public.customers order by created_at limit 1")
      localSql(`update public.customers set phone = '8888-RETIRO' where id = '${cli}'`)
      const r1 = retirar('15s')
      ok(r1.codigo === 2 && /sin enviar/.test(r1.out) && estadoNodo() === 'activo',
        `Sin internet y con un cambio sin enviar, el instalador NO retira el servidor (código ${r1.codigo})`)
      proxy = spawn('node', ['e2e/nube_proxy.cjs'], { stdio: 'ignore' })
      const r2 = retirar('3m')
      ok(r2.codigo === 0 && estadoNodo() === 'revocado', `Con internet, primero envía lo pendiente y después se retira (código ${r2.codigo})`)
      ok(nubeSql(`select phone from public.customers where id = '${cli}'`) === '8888-RETIRO', 'El último cambio de la tienda llegó a la nube antes del retiro')
      ok(nubeSql(`select count(*) from public.audit_logs where action = 'servidor_local_retirado' and entity_id = '${nodo}'`) === '1', 'El retiro queda en la bitácora de la nube')
      ok(existsSync(`${OUT}/srv/datos/basedatos`) && readFileSync(`${OUT}/srv/datos/registros/retiro.log`, 'utf8').includes('Servidor de la tienda retirado'),
        'Los datos de la tienda se conservan y el retiro queda registrado en la computadora')
      ok(retirar('5s').codigo === 0, 'Volver a ejecutar el instalador después del retiro no falla')
    }
  } finally {
    proxy.kill()
  }

  ok(blocked.length === 0, `El navegador solo habló con el servidor de la tienda${blocked.length ? ': ' + blocked.slice(0, 3).join(', ') : ''}`)
} catch (e) {
  failed++
  console.log('FALLO (excepción):', e.message)
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${process.env.E2E_SHOT_DIR ?? OUT}/fallo-${Date.now()}.png` }).catch(() => {})
} finally {
  await browser.close()
  try { await stopServer() } catch { /* ya detenido */ }
}
if (failed) { console.log(`${failed} PRUEBA(S) FALLARON`); process.exit(1) }
console.log('PRUEBAS DEL SERVIDOR DE LA TIENDA PASARON')

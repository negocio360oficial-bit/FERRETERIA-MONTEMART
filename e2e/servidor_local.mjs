// Servidor de la tienda, de punta a punta en el navegador (ver e2e/servidor_local.sh).
// El navegador solo puede hablar con el servidor de la tienda; la "nube" se apaga
// después de la copia inicial para probar que todo funciona sin ella.
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const OUT = process.env.E2E_OUT
const BASE = 'http://127.0.0.1:8090'
const PASSWORD = process.env.E2E_PASSWORD
let failed = 0
const ok = (cond, label) => { if (cond) console.log(`OK: ${label}`); else { failed++; console.log(`FALLO: ${label}`) } }
const waitOk = (p, label) => p.then(() => ok(true, label), () => ok(false, label))

const srvConf = () => JSON.parse(readFileSync(`${OUT}/srv/datos/servidor.json`, 'utf8'))
const localSql = (q) => execFileSync('psql', ['-At', '-h', '127.0.0.1', '-p', '54339', '-U', 'postgres', '-d', 'montemart', '-c', q],
  { encoding: 'utf8', env: { ...process.env, PGPASSWORD: srvConf().pg_password } }).trim()
const nubeSql = (q) => execFileSync('psql', ['-At', '-d', 'erp_nube', '-c', q], { encoding: 'utf8' }).trim()

let srv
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
async function newPage(browser) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  await ctx.route('**/*', (route) => {
    const u = route.request().url()
    if (u.startsWith(BASE)) return route.continue()
    blocked.push(u)
    return route.abort()
  })
  const page = await ctx.newPage()
  page.on('dialog', (d) => d.accept())
  return { ctx, page }
}
async function login(page, user, pw = PASSWORD) {
  await page.goto(`${BASE}/#/login`)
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
    await page.getByPlaceholder('XXXXX-XXXXX').fill('ZZZZZ-ZZZZZ')
    await page.getByRole('button', { name: 'Vincular y copiar datos' }).click()
    await waitOk(page.getByText(/no válido o vencido/).first().waitFor({ timeout: 15000 }), 'Un código equivocado se rechaza')
    await page.getByPlaceholder('XXXXX-XXXXX').fill(process.env.E2E_CODE)
    await page.getByRole('button', { name: 'Vincular y copiar datos' }).click()
    await waitOk(page.getByText(/✔ Listo: Ferretería E2E/).first().waitFor({ timeout: 60000 }), 'Con el código correcto se vincula y copia los datos')
    ok(localSql('select count(*) from public.products') === nubeSql('select count(*) from public.products'), 'Los productos quedaron copiados')
    ok(localSql('select count(*) from public.sales') === nubeSql('select count(*) from public.sales'), 'Las ventas quedaron copiadas')
    ok(localSql('select count(*) from auth.users') === '2', 'Las cuentas de la empresa quedaron copiadas')
    ok(localSql("select count(*) from public.audit_logs") === nubeSql("select count(*) from public.audit_logs where company_id = (select id from public.companies limit 1)"), 'La bitácora quedó copiada')
    ok(nubeSql("select count(*) from public.audit_logs where action = 'servidor_local_vinculado'") === '1', 'La nube registra la vinculación')
    await ctx.close()
  }

  // ------------------------------------------------ se apaga la nube
  process.kill(Number(process.env.NUBE_PID))
  await new Promise((r) => setTimeout(r, 500))
  let nubeCaida = false
  try { await fetch('http://127.0.0.1:3557/rest/v1/') } catch { nubeCaida = true }
  ok(nubeCaida, 'La nube está apagada (sin internet)')

  {
    const { ctx, page } = await newPage(browser)
    await login(page, 'cajero@e2e.local', 'equivocada')
    await waitOk(page.getByText(/incorrect|inválid|credenciales/i).first().waitFor({ timeout: 10000 }), 'Sin internet: contraseña equivocada no entra')
    await login(page, 'dueno@e2e.local')
    await waitOk(page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 15000 }), 'Sin internet: se entra con el mismo correo y contraseña')
    await waitOk(page.getByText('Servidor de la tienda', { exact: true }).first().waitFor({ timeout: 10000 }), 'El pie indica que trabaja con el servidor de la tienda')
    await page.waitForTimeout(1500)
    ok(Number(localSql("select count(*) from public.audit_logs where action = 'inicio_sesion' and id >= 1000000000000")) >= 1, 'El inicio de sesión queda en la bitácora local (numeración local)')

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
    ok(newNum > lastNum, `La numeración continúa después de la de la nube (${lastNum} → ${newNum})`)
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
    ok(st.operaciones_locales > 0, `El panel muestra las operaciones hechas en la tienda (${st.operaciones_locales})`)
  }

  // ------------------------------------------------ reinicio de la computadora
  await stopServer()
  await startServer()
  {
    const { ctx, page } = await newPage(browser)
    await login(page, 'nuevo', 'Nuevo-2026-ok')
    await waitOk(page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 15000 }), 'Después de reiniciar, todo sigue (se entra y los datos están)')
    ok(Number(localSql("select count(*) from public.sales")) === Number(nubeSql('select count(*) from public.sales')) + 1, 'La venta hecha sin internet sigue guardada')
    await ctx.close()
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

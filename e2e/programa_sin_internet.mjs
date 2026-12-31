// Ver e2e/programa_sin_internet.sh. El sistema compilado en Chromium, con la copia local.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
// El sitio desde «localhost» y la nube desde 127.0.0.1: direcciones distintas, como Pages y Supabase.
const APP = 'http://localhost:3557/app/index.html'
const PASSWORD = process.env.E2E_PASSWORD
const PERFIL = mkdtempSync(join(tmpdir(), 'perfil-programa-'))
const nubeSql = (q) => execFileSync('psql', ['-At', '-d', 'erp_nube', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim()
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
let ctxActual = null
let page0Log = []
const ok = (c, label) => { if (c) console.log(`OK: ${label}`); else { failed++; console.log(`FALLO: ${label}`) } }
const waitOk = (p, label) => p.then(() => ok(true, label), (e) => ok(false, `${label} (${String(e?.message ?? e).split('\n')[0]})`))
async function hasta(f, ms = 60000) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) { if (await f()) return true; await esperar(500) }
  return false
}

async function abrirPrograma(sinInternet = false) {
  const ctx = await chromium.launchPersistentContext(PERFIL, { viewport: { width: 1366, height: 860 }, locale: 'es-NI', timezoneId: 'America/Managua' })
  ctxActual = ctx
  if (process.env.E2E_DEPURAR) await ctx.addInitScript(() => { try { localStorage.setItem('montemart.depurar_copia', '1') } catch { /* */ } })
  page0Log = []
  if (sinInternet) await ctx.setOffline(true)
  const page = ctx.pages()[0] ?? await ctx.newPage()
  page.on('pageerror', (e) => console.log('  (error en la página)', e.message))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) || m.text().startsWith('[copia]')) console.log(`  (consola ${m.type()})`, m.text().slice(0, 300)) })
  // Ninguna petición sale a otra dirección que la nube simulada.
  page.on('request', (r) => { const u = new URL(r.url()); if (!['127.0.0.1:3557', 'localhost:3557'].includes(u.host) && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob')) console.log('  (petición externa)', r.url()) })
  return { ctx, page }
}

async function entrar(page, usuario, clave = PASSWORD) {
  await page.getByLabel('Usuario o correo').fill(usuario)
  await page.getByLabel('Contraseña').fill(clave)
  await page.getByRole('button', { name: 'Ingresar' }).click()
}
async function salir(page) {
  await page.getByRole('button', { name: 'Cerrar sesión' }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar sesión' }).click()
  await page.getByLabel('Usuario o correo').waitFor({ timeout: 15000 })
}
// Lo que la barra de abajo dice que falta enviar (null si la copia no está lista).
const pendientes = async (page) => {
  const v = await page.getByTestId('copia-local-pie').getAttribute('data-pendientes', { timeout: 5000 }).catch(() => null)
  return v == null || v === '' ? null : Number(v)
}
async function vender(page, codigo, n) {
  const search = page.getByPlaceholder(/Escanee o escriba/)
  await search.waitFor({ timeout: 30000 })
  await search.fill(`${n}*${codigo}`); await search.press('Enter')
  await page.getByText('Martillo de uña').first().waitFor({ timeout: 15000 })
  const imp = page.getByLabel('Imprimir al cobrar')
  if (await imp.isChecked().catch(() => false)) await imp.uncheck()
  await page.keyboard.press('F12')
  await page.getByRole('button', { name: 'Exacto', exact: true }).click()
  await page.getByRole('button', { name: /Cobrar \(Enter\)/ }).click()
}

const mart = () => nubeSql("select id from public.products where code = 'MART'")
const ventasNube = () => Number(nubeSql('select count(*) from public.sales'))
const stockNube = () => Number(nubeSql("select quantity from public.inventory_stock where product_id = (select id from public.products where code = 'MART')"))
const precioNube = () => nubeSql("select pp.price from public.product_prices pp join public.price_lists l on l.id = pp.price_list_id where l.position = 1 and pp.product_id = (select id from public.products where code = 'MART')")

try {
  const ventas0 = ventasNube(), stock0 = stockNube()
  // Foto del martillo en el «Storage» de la nube simulada (PNG de 2×2).
  const foto = `${nubeSql("select company_id from public.products where code = 'MART'")}/${mart()}-foto.png`
  mkdirSync(join(process.env.E2E_OUT, 'nube_storage', foto.split('/')[0]), { recursive: true })
  writeFileSync(join(process.env.E2E_OUT, 'nube_storage', foto), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64'))
  nubeSql(`update public.products set image_url = '${foto}' where code = 'MART'`)
  // ------------------------------------------------ con internet: la dueña activa la copia en esta computadora
  {
    const { ctx, page } = await abrirPrograma()
    // Como lo abre el programa de Windows (versión 4), en una computadora que antes abría
    // siempre el servidor de la tienda anterior: el programa nuevo no lo manda ahí.
    await page.goto(APP + '#/login')
    await page.evaluate(() => {
      localStorage.setItem('montemart-servidor-tienda', JSON.stringify({ activo: true, nombre: 'VIEJA', direcciones: ['http://192.168.0.9:8080'], actualizado: new Date().toISOString() }))
      localStorage.setItem('montemart-abrir-servidor', '1')
    })
    await page.goto(APP + '?escritorio=4#/login')
    await page.getByLabel('Contraseña').waitFor({ timeout: 20000 })
    ok(await page.getByTestId('ir-al-servidor').count() === 0, 'El programa nuevo no manda al servidor de la tienda anterior')
    await page.evaluate(() => { localStorage.removeItem('montemart-servidor-tienda'); localStorage.removeItem('montemart-abrir-servidor') })
    await entrar(page, 'dueno@e2e.local')
    await page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 20000 })
    await waitOk(page.getByTestId('aviso-activar-copia').getByText('Activar ahora').waitFor({ timeout: 15000 }),
      'En el programa, mientras no se activa, se avisa cómo trabajar sin internet')
    await page.goto(APP + '#/configuracion')
    await page.getByText('Trabajar sin internet en esta computadora', { exact: true }).waitFor({ timeout: 20000 })
    await page.getByLabel('Nombre de esta computadora').fill('Caja 1')
    await page.getByLabel('Su contraseña').fill(PASSWORD)
    await page.getByRole('button', { name: 'Activar en esta computadora' }).click()
    await waitOk(page.getByText('Listo: esta computadora ya puede trabajar sin internet').waitFor({ timeout: 120000 }), 'La dueña activa el trabajo sin internet en esta computadora (copia de los datos)')
    await waitOk(page.getByTestId('copia-local-pie').getByText('Lista para trabajar sin internet').waitFor({ timeout: 30000 }), 'La barra de abajo dice que está lista para trabajar sin internet')
    ok(await page.getByTestId('aviso-activar-copia').count() === 0, 'Activada, el aviso para activarla desaparece')
    const nodo = nubeSql("select string_agg(name || ':' || tipo || ':' || coalesce(numero::text, '-'), ',') from app.sync_nodes where status = 'activo'")
    ok(nodo === 'Caja 1:programa:1', `La nube la registra como computadora con programa, n.º 1 (${nodo})`)

    // Abre turno y vende con internet (el cajero confirma con su usuario y contraseña).
    await page.goto(APP + '#/pos')
    await page.getByText('Abrir turno de caja').first().waitFor({ timeout: 20000 })
    const v = await page.getByLabel('Caja').locator('option', { hasText: 'CAJA1' }).getAttribute('value')
    await page.getByLabel('Caja').selectOption(v)
    await page.getByLabel('Fondo inicial en córdobas (C$)').fill('500')
    await page.getByRole('button', { name: 'Abrir turno' }).click()
    await page.getByLabel('Usuario del cajero').fill('cajero@e2e.local')
    await page.getByLabel('Contraseña del cajero').fill(PASSWORD)
    await page.getByRole('button', { name: 'Abrir turno' }).click()
    await vender(page, 'MART', 1)
    ok(await hasta(() => ventasNube() === ventas0 + 1, 20000), 'Con internet la venta va directo a la nube')
    // La copia se pone al día (recibe la venta) y guarda sus archivos para abrir sin internet.
    ok(await hasta(async () => (await pendientes(page)) === 0, 60000), 'La copia queda al día')
    const archivos = await hasta(() => page.evaluate(async () => (await (await caches.open('montemart-copia-archivos')).keys()).length > 20), 60000)
    ok(archivos, 'El programa guardó los archivos de la base para abrir sin internet')
    ok(await hasta(() => page.evaluate(async () => (await (await caches.open('montemart-copia-fotos')).keys()).some((r) => r.url.endsWith('-foto.png'))), 60000),
      'El programa guardó las fotos de los productos para verlas sin internet')
    await esperar(16000) // un ciclo de sincronización más: recibe la venta hecha en la nube
    await ctx.close()
  }

  // ------------------------------------------------ se va el internet y se cierra/abre el programa
  {
    const { ctx, page } = await abrirPrograma(true)
    await page.goto(APP + '#/')
    await page.getByRole('button', { name: 'Cerrar sesión' }).first().waitFor({ timeout: 60000 })
      .then(() => ok(true, 'Sin internet el programa abre igual (la sesión del cajero sigue)'), () => ok(false, 'Sin internet el programa abre igual'))
    await salir(page)
    await waitOk(page.getByTestId('login-copia-local').waitFor({ timeout: 10000 }), 'La pantalla de entrada explica quién puede entrar sin internet')
    await entrar(page, 'cajero@e2e.local', 'equivocada')
    await waitOk(page.getByText('Usuario o contraseña incorrectos').waitFor({ timeout: 15000 }), 'Sin internet, una contraseña equivocada no entra')
    await entrar(page, 'cajero@e2e.local')
    await waitOk(page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 30000 }), 'Sin internet entra el cajero que ya había entrado en esta computadora')
    await waitOk(page.getByTestId('aviso-copia-local').waitFor({ timeout: 15000 }), 'Arriba se avisa que se trabaja con la copia de esta computadora')
    await page.goto(APP + '#/pos')
    await vender(page, 'MART', 2)
    await waitOk(page.getByText(/TA1-000001/).first().waitFor({ timeout: 20000 }), 'Sin internet se vende con el mismo turno, con la serie de esta computadora (TA1-000001)')
    ok(ventasNube() === ventas0 + 1, 'La nube todavía no la tiene (no hay internet)')

    // Sin internet, el cajero recibe un abono desde la caja (F7) y entra a su turno.
    await page.getByPlaceholder(/Escanee o escriba/).focus(); await page.keyboard.press('F7')
    const credito = page.getByRole('dialog', { name: 'Clientes a crédito' })
    await waitOk(credito.getByText('Constructora Prueba').first().waitFor({ timeout: 20000 }), 'Sin internet, F7 muestra los clientes a crédito')
    await credito.getByRole('button', { name: 'Abonar' }).click()
    const ab = page.getByRole('dialog', { name: 'Abono de Constructora Prueba' })
    await ab.getByLabel('Monto').fill('20')
    await ab.getByText('Imprimir recibo').click()
    await ab.getByRole('button', { name: 'Registrar abono' }).click()
    await waitOk(page.getByText(/Abono .* registrado/).first().waitFor({ timeout: 20000 }), 'Sin internet se registra el abono')
    await page.keyboard.press('Escape')
    ok(nubeSql('select count(*) from public.customer_payments') === '0', 'La nube todavía no tiene el abono')

    // La dueña entra sin internet y cambia un precio.
    await salir(page)
    await entrar(page, 'dueno@e2e.local')
    await page.waitForURL((u) => !u.hash.startsWith('#/login'), { timeout: 30000 })
    await page.goto(APP + `#/productos/${mart()}`)
    const precio = page.getByLabel(/^1\. /)
    await precio.waitFor({ timeout: 20000 })
    const img = page.getByAltText('Imagen del producto')
    ok(await hasta(() => img.evaluate((e) => e.complete && e.naturalWidth === 2).catch(() => false), 15000), 'Sin internet se ve la foto del producto')
    await precio.fill('130')
    await page.getByRole('button', { name: 'Guardar' }).click()
    await waitOk(page.getByText(/guardad|actualizad/i).first().waitFor({ timeout: 15000 }), 'Sin internet la dueña cambia el precio del martillo')
    ok(precioNube() !== '130.00', 'La nube todavía tiene el precio anterior')

    // ------------------------------------------------ vuelve el internet: todo llega solo a la nube
    await ctx.setOffline(false)
    ok(await hasta(() => ventasNube() === ventas0 + 2 && precioNube() === '130.00', 90000), `Al volver el internet la venta y el precio llegan a la nube (${ventasNube() - ventas0} ventas, precio ${precioNube()})`)
    ok(stockNube() === stock0 - 3, `Inventario de la nube: ${stock0} − 1 − 2 = ${stockNube()}`)
    ok(nubeSql("select count(*) from public.sales where number = 'TA1-000001'") === '1', 'La venta sin internet conserva su número en la nube')
    ok(await hasta(() => nubeSql(`select count(*) || '/' || sum(p.amount) || '/' || bool_and(s.status = 'abierto') || '/' || (select balance from public.accounts_receivable limit 1)
        from public.customer_payments p join public.cash_sessions s on s.id = p.session_id`) === '1/20.00/true/95.00', 30000),
      `El abono hecho sin internet llega a la nube una vez, en el turno del cajero, y el saldo baja a 95 (${nubeSql("select count(*) || '/' || coalesce(sum(amount), 0) from public.customer_payments")})`)
    ok(await hasta(async () => (await pendientes(page)) === 0, 60000), 'No queda nada por enviar')
    ok(nubeSql("select count(*) from app.sync_avisos") === '0', 'Sin avisos de descuadre')
    const emisor = () => page.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x))
      const t = k ? JSON.parse(localStorage.getItem(k)).access_token : ''
      try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).iss ?? 'nube' } catch { return 'ninguno' }
    })
    ok(await hasta(async () => (await emisor()) === 'nube', 30000), 'Con internet, la sesión iniciada sin internet se cambia por una de la nube')

    // ------------------------------------------------ la dueña la desactiva (todo ya está en la nube)
    await page.goto(APP + '#/configuracion')
    await page.getByRole('button', { name: 'Desactivar en esta computadora' }).click()
    await page.getByRole('button', { name: 'Desactivar', exact: true }).click()
    ok(await hasta(() => nubeSql("select count(*) from app.sync_nodes where tipo = 'programa' and status = 'activo'") === '0', 30000), 'Al desactivarla, la nube la revoca')
    await page.waitForLoadState('load')
    ok(await hasta(() => page.evaluate(async () => !localStorage.getItem('montemart.copia_local_borrar')
      && !(await indexedDB.databases()).some((d) => d.name?.includes('montemart-copia'))
      && !(await caches.has('montemart-copia-fotos'))).catch(() => false), 30000), 'Se borra la copia de esta computadora (datos, fotos y contraseñas guardadas)')
    await page.getByText('Trabajar sin internet en esta computadora', { exact: true }).waitFor({ timeout: 20000 })
    ok(await page.getByRole('button', { name: /^Activar/ }).count() > 0, 'Se puede volver a activar')
    await ctx.close()
  }
} catch (e) {
  failed++
  for (const c of [ctxActual]) await c?.pages()[0]?.screenshot({ path: join(process.env.E2E_OUT, 'fallo.png') }).catch(() => undefined)
  console.log('  captura:', join(process.env.E2E_OUT, 'fallo.png'))
  console.log('FALLO: error inesperado', e)
}
console.log(failed ? `\n${failed} FALLO(S)` : '\nTODO OK')
process.exit(failed ? 1 : 0)

// Varias computadoras de la tienda, cada una con su copia (ver e2e/varias_computadoras.sh).
// Se usa la API igual que la app (PostgREST + /auth/v1 del servidor de cada computadora).
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'

const OUT = process.env.E2E_OUT
const PASSWORD = process.env.E2E_PASSWORD
const PC = {
  A: { base: 'http://127.0.0.1:8090', pg: '54339', cmd: process.env.SRV_CMD_A },
  B: { base: 'http://127.0.0.1:8091', pg: '54341', cmd: process.env.SRV_CMD_B },
}
let failed = 0
const ok = (cond, label) => { if (cond) console.log(`OK: ${label}`); else { failed++; console.log(`FALLO: ${label}`) } }
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))
const conf = (L) => JSON.parse(readFileSync(`${OUT}/srv${L}/datos/servidor.json`, 'utf8'))
const sqlEn = (L, q) => execFileSync('psql', ['-At', '-h', '127.0.0.1', '-p', PC[L].pg, '-U', 'postgres', '-d', 'montemart', '-c', q],
  { encoding: 'utf8', env: { ...process.env, PGPASSWORD: conf(L).pg_password } }).trim()
const nubeSql = (q) => execFileSync('psql', ['-At', '-d', 'erp_nube', '-c', q], { encoding: 'utf8' }).trim()

async function arrancar(L) {
  spawn('su', ['postgres', '-c', PC[L].cmd], { stdio: ['ignore', 'ignore', process.env.E2E_VERBOSE ? 'inherit' : 'ignore'], detached: true })
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`${PC[L].base}/auth/v1/health`)).ok) return } catch { /* aún no */ }
    await esperar(500)
  }
  throw new Error(`La computadora ${L} no arrancó`)
}
const estado = (L) => fetch(`${PC[L].base}/servidor/api/estado`).then((x) => x.json()).catch(() => null)
async function configurar(L, extra = {}) {
  return fetch(`${PC[L].base}/servidor/api/configurar`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario: 'dueno@e2e.local', password: PASSWORD, ...extra }) }).then((x) => x.json())
}
async function entrar(L, email) {
  const r = await fetch(`${PC[L].base}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }) }).then((x) => x.json())
  if (!r.access_token) throw new Error(`No se pudo entrar en ${L}: ${JSON.stringify(r)}`)
  return r.access_token
}
async function rpc(L, tk, fn, args) {
  const r = await fetch(`${PC[L].base}/rest/v1/rpc/${fn}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}`, apikey: tk }, body: JSON.stringify(args) })
  const t = await r.text()
  try { return JSON.parse(t) } catch { return t }
}
async function alDia(L, cond = () => true, ms = 90000) {
  const t0 = Date.now()
  let st
  while (Date.now() - t0 < ms) {
    st = await estado(L)
    if (st?.sync && !st.sync.error && st.sync.pendientes === 0 && cond()) return true
    await esperar(1000)
  }
  console.log(`  (estado de ${L}: ${JSON.stringify(st?.sync)})`)
  return false
}
const huella = `select concat_ws('|',
  (select count(*) || ':' || coalesce(sum(total), 0) from public.sales),
  (select string_agg(number, ',' order by number) from public.sales),
  (select count(*) || ':' || coalesce(sum(quantity), 0) from public.sale_items),
  (select count(*) || ':' || coalesce(sum(amount), 0) from public.sale_payments),
  (select count(*) || ':' || coalesce(sum(quantity), 0) from public.inventory_movements),
  (select string_agg(quantity::text, ',' order by product_id) from public.inventory_stock),
  (select string_agg(number || ':' || status, ',' order by number) from public.cash_sessions),
  (select count(*) from public.cash_movements),
  (select string_agg(doc_type || ':' || series || '=' || next_number, ',' order by branch_id, doc_type, series) from public.document_sequences),
  (select string_agg(name, ',' order by code) from public.customers),
  (select string_agg(code || ':' || name, ',' order by code) from public.products),
  (select string_agg(code || ':' || coalesce(sync_node_name, ''), ',' order by code) from public.registers))`
const stockMart = `select quantity from public.inventory_stock where product_id = (select id from public.products where code = 'MART')`

try {
  await arrancar('A'); await arrancar('B')
  // ------------------------------------------------ las dos se configuran solas, sin preguntas
  for (const L of ['A', 'B']) {
    const r = await configurar(L)
    let st = await estado(L)
    for (let i = 0; i < 90 && !(st?.vinculado && st?.copia_inicial); i++) { await esperar(1000); st = await estado(L) }
    ok(st?.vinculado && st?.copia_inicial, `La computadora ${L} se configura con usuario y contraseña sin preguntar nada (${r.estado})`)
  }
  ok(nubeSql("select string_agg(name || '=' || numero, ',' order by numero) from app.sync_nodes where status = 'activo'") === 'CAJA-A=1,CAJA-B=2',
    'La nube tiene las dos computadoras activas, cada una con su número')
  ok(conf('A').numero === 1 && conf('B').numero === 2, 'Cada computadora sabe su número')
  ok(sqlEn('B', "select valor from app.sync_local where clave = 'numero'") === '2', 'La base de B guarda su identidad')

  // ------------------------------------------------ cada una abre su turno
  const tkA = await entrar('A', 'dueno@e2e.local'), tkB = await entrar('B', 'cajero@e2e.local'), tkA2 = await entrar('B', 'dueno@e2e.local')
  const co = sqlEn('A', 'select id from public.companies limit 1')
  const caja = (c) => sqlEn('A', `select id from public.registers where code = '${c}'`)
  const efe = sqlEn('A', "select id from public.payment_methods where code = 'EFE'")
  const mart = sqlEn('A', "select id from public.products where code = 'MART'")
  const sA = await rpc('A', tkA, 'open_cash_session', { p_register: caja('CAJA1'), p_opening_amount: 500 })
  // Cuando B ya sabe que CAJA1 es de A, no la deja abrir.
  let sabe = false
  for (let i = 0; i < 60 && !sabe; i++) { sabe = sqlEn('B', `select sync_node_name from public.registers where code = 'CAJA1'`) === 'CAJA-A'; if (!sabe) await esperar(1000) }
  const robo = await rpc('B', tkB, 'open_cash_session', { p_register: caja('CAJA1'), p_opening_amount: 0 })
  ok(sabe && JSON.stringify(robo).includes('asignada a la computadora'), `B no puede abrir la caja que es de A (${JSON.stringify(robo).slice(0, 120)})`)
  const sB = await rpc('B', tkB, 'open_cash_session', { p_register: caja('CAJA2'), p_opening_amount: 300 })
  ok(sA?.ok !== false && sB?.ok !== false, `Las dos abren turno a la vez (${JSON.stringify(sA)} / ${JSON.stringify(sB)})`)
  ok(sqlEn('A', `select number from public.cash_sessions where status = 'abierto' and sync_node_name = 'CAJA-A'`) === '10001'
    && sqlEn('B', `select number from public.cash_sessions where status = 'abierto' and sync_node_name = 'CAJA-B'`) === '20001', 'Cada computadora numera sus turnos en su propio bloque')
  const miTurno = await rpc('B', tkB, 'my_cash_session', { p_company: co })
  ok(JSON.stringify(miTurno).includes('20001'), 'my_cash_session devuelve el turno de esta computadora')

  const vender = (L, tk, n) => rpc(L, tk, 'create_sale', { p_company: co, p_sale: {
    lines: [{ product_id: mart, quantity: n }], payments: [{ method_id: efe, amount: 115 * n }], client_request_id: crypto.randomUUID() } })
  // ------------------------------------------------ venden a la vez, con internet
  const [vA, vB] = await Promise.all([vender('A', tkA, 2), vender('B', tkB, 3)])
  ok(vA?.ok !== false && vB?.ok !== false, `Las dos venden al mismo tiempo (${JSON.stringify(vA).slice(0, 80)} / ${JSON.stringify(vB).slice(0, 80)})`)
  const numA = sqlEn('A', "select number from public.sales where number like 'TA1-%'"), numB = sqlEn('B', "select number from public.sales where number like 'TA2-%'")
  ok(numA === 'TA1-000001' && numB === 'TA2-000001', `Cada computadora tiene su propia serie de tickets (${numA}, ${numB}): nunca chocan`)
  const todas = (c) => PC.A && ['A', 'B'].every((L) => sqlEn(L, 'select count(*) from public.sales') === nubeSql('select count(*) from public.sales')) && c()
  ok(await alDia('A', () => todas(() => true)) && await alDia('B', () => todas(() => true)), 'Las ventas de cada una llegan a la nube y a la otra')
  ok([sqlEn('A', stockMart), sqlEn('B', stockMart), nubeSql(stockMart)].every((x) => Number(x) === 7), `Inventario igual en las tres: 12 − 2 − 3 = 7 (${sqlEn('A', stockMart)}, ${sqlEn('B', stockMart)}, ${nubeSql(stockMart)})`)

  // ------------------------------------------------ se cae el internet: cada una sigue vendiendo
  execFileSync('pkill', ['-f', 'node e2e/nube_proxy.cjs'])
  await esperar(1000)
  for (let i = 0; i < 2; i++) { await vender('A', tkA, 1); await vender('B', tkB, 2) }
  // La venta del último martillo en las dos: se vende igual y queda la alerta de existencia negativa.
  ok(Number(sqlEn('A', stockMart)) === 5 && Number(sqlEn('B', stockMart)) === 3, 'Sin internet, cada una descuenta lo suyo')
  await vender('A', tkA, 3); await vender('B', tkB, 2)
  // Las dos cambian el mismo cliente sin conexión (cada una distinto).
  const editar = (L, tk, name) => fetch(`${PC[L].base}/rest/v1/customers?code=eq.CONST`, { method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}`, apikey: tk, Prefer: 'return=minimal' }, body: JSON.stringify({ name }) }).then((r) => r.status)
  const eds = [await editar('A', tkA, 'Constructora (cambio en A)'), await editar('B', tkA2, 'Constructora (cambio en B)')]
  ok(eds.every((x) => x < 300), `Las dos cambian el mismo cliente sin conexión (${eds})`)
  // Las dos crean sin conexión un producto con el MISMO código y lo venden.
  const unidad = sqlEn('A', "select id from public.product_units where code = 'UND'")
  const lista = sqlEn('A', 'select id from public.price_lists where position = 1')
  const crear = (L, tk, nombre) => rpc(L, tk, 'save_product', { p_company: co, p: { code: 'DUP', name: nombre, unit_id: unidad,
    prices: [{ price_list_id: lista, price: 50 }] } })
  const pA = await crear('A', tkA, 'Producto nuevo creado en A'), pB = await crear('B', tkA2, 'Producto nuevo creado en B')
  ok(pA?.id && pB?.id && pA.id !== pB.id, `Las dos crean el producto «DUP» sin conexión (${JSON.stringify(pA).slice(0, 60)} / ${JSON.stringify(pB).slice(0, 60)})`)
  const wh = sqlEn('A', 'select id from public.warehouses where is_default limit 1')
  for (const [L, tk] of [['A', tkA], ['B', tkA2]]) {
    await rpc(L, tk, 'post_inventory_document', { p_company: co, p_doc: { doc_type: 'entrada', warehouse_id: wh, reason: 'otro',
      lines: [{ product_id: sqlEn(L, "select id from public.products where code = 'DUP'"), quantity: 5, unit_cost: 20 }] } })
  }
  const venderDup = (L, tk) => rpc(L, tk, 'create_sale', { p_company: co, p_sale: {
    lines: [{ product_id: sqlEn(L, "select id from public.products where code = 'DUP'"), quantity: 1 }],
    payments: [{ method_id: efe, amount: 50 }], client_request_id: crypto.randomUUID() } })
  const dA = await venderDup('A', tkA), dB = await venderDup('B', tkB)
  ok(dA?.ok === true && dB?.ok === true, `Cada una vende su producto «DUP» sin conexión (${JSON.stringify(dA).slice(0, 80)})`)
  ok(sqlEn('A', "select count(*) from public.sales where number like 'TA1-%'") === '5' && sqlEn('B', "select count(*) from public.sales where number like 'TA2-%'") === '5',
    'Sin internet, cada una siguió con su serie')

  // ------------------------------------------------ vuelve el internet: todo converge
  spawn('node', ['e2e/nube_proxy.cjs'], { stdio: 'ignore', detached: true }).unref()
  const iguales = () => { const h = nubeSql(huella); return sqlEn('A', huella) === h && sqlEn('B', huella) === h }
  let conv = false
  for (let i = 0; i < 4 && !conv; i++) conv = (await alDia('A')) && (await alDia('B')) && (await alDia('A', iguales, 30000))
  const h = nubeSql(huella)
  ok(conv, 'Al volver el internet, la nube y las dos computadoras quedan iguales')
  for (const L of ['A', 'B']) {
    const a = sqlEn(L, huella).split('|'), n = h.split('|')
    n.forEach((x, i) => { if (a[i] !== x) console.log(`  diferencia en ${L} (parte ${i}): nube=${x} · ${L}=${a[i]}`) })
  }
  ok(sqlEn('A', huella) === h && sqlEn('B', huella) === h, `Sin descuadres: ventas, pagos, inventario, turnos y numeración idénticos (${h.slice(0, 160)}…)`)
  ok([sqlEn('A', stockMart), sqlEn('B', stockMart), nubeSql(stockMart)].every((x) => Number(x) === -4), `Inventario final = 12 − 16 vendidos = −4 en las tres (${nubeSql(stockMart)}, ${sqlEn('A', stockMart)}, ${sqlEn('B', stockMart)})`)
  ok(nubeSql("select count(*) from app.sync_avisos where tipo = 'existencia_negativa'") === '1'
    && sqlEn('A', "select count(*) from app.sync_avisos where tipo = 'existencia_negativa'") === '1',
    'Se vendió el último martillo en las dos: queda una alerta de faltante para revisar')
  const cli = nubeSql("select name from public.customers where code = 'CONST'")
  ok(cli.startsWith('Constructora (cambio en') && sqlEn('A', "select name from public.customers where code = 'CONST'") === cli
    && sqlEn('B', "select name from public.customers where code = 'CONST'") === cli, `El mismo cliente cambiado en las dos queda igual en las tres (${cli})`)
  const dups = nubeSql("select string_agg(code, ',' order by code) from public.products where code like 'DUP%'")
  ok(/^DUP,DUP-[0-9A-F]{4}$/.test(dups), `El código repetido se resolvió solo: uno queda «DUP» y el otro con sufijo, igual en las tres (${dups})`)
  for (const L of ['A', 'B']) {
    const st = await estado(L)
    ok(st?.sync && st.sync.errores === 0 && !st.sync.error, `${L} no tiene errores de sincronización (${JSON.stringify(st?.sync)})`)
  }
  ok(nubeSql("select count(*) from public.sale_items si join public.products p on p.id = si.product_id where p.code like 'DUP%'") === '2',
    'Las ventas de los dos productos «DUP» llegaron a la nube')
  ok(nubeSql("select count(*) from app.sync_avisos where tipo = 'codigo_repetido'") === '1', 'Queda un aviso del código repetido para revisarlo')
  {
    const tkNube = (await fetch('http://127.0.0.1:3557/auth/v1/token?grant_type=password', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dueno@e2e.local', password: PASSWORD }) }).then((x) => x.json())).access_token
    const av = await fetch('http://127.0.0.1:3557/rest/v1/rpc/sync_avisos_list', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tkNube}`, apikey: tkNube }, body: JSON.stringify({ p_company: co }) }).then((x) => x.json())
    ok(Array.isArray(av) && av.some((a) => /Existencia negativa: «Martillo/.test(a.texto)) && av.some((a) => /código de producto «DUP»/.test(a.texto)),
      `En el sistema en línea la dueña ve los avisos con texto claro (${Array.isArray(av) ? av.map((a) => a.texto.slice(0, 50)).join(' | ') : JSON.stringify(av)})`)
    // Cada computadora recibe en su próxima vuelta de sincronización: se espera hasta 60 s a que ambas estén al día.
    let nodos = []
    for (let i = 0; i < 30; i++) {
      nodos = await fetch('http://127.0.0.1:3557/rest/v1/rpc/sync_nodes_list', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tkNube}`, apikey: tkNube }, body: JSON.stringify({ p_company: co }) }).then((x) => x.json())
      if (Array.isArray(nodos) && nodos.every((n) => n.por_recibir === 0)) break
      await new Promise((r) => setTimeout(r, 2000))
    }
    if (!(Array.isArray(nodos) && nodos.every((n) => n.por_recibir === 0))) {
      console.log('  ' + nubeSql(`select string_agg(n.name || ':' || n.pull_cursor || ' max ' || (select max(id) from app.sync_changes), ' / ') from app.sync_nodes n where status = 'activo'`))
      console.log('  ' + nubeSql(`select string_agg(x, ' ; ') from (select c.tabla || ' ' || coalesce(n.name, 'nube') || ' ' || count(*) as x from app.sync_changes c left join app.sync_nodes n on n.id = c.origen
        where c.id > (select min(pull_cursor) from app.sync_nodes where status = 'activo') group by c.tabla, n.name) y`))
    }
    ok(Array.isArray(nodos) && nodos.length === 2 && nodos.every((n) => n.numero && n.last_push_at && n.last_pull_at && n.por_recibir === 0),
      `La nube muestra cada computadora con su número, último envío y recepción, al día (${JSON.stringify(nodos.map((n) => [n.numero, n.name, n.por_recibir]))})`)
  }
  ok(nubeSql("select count(*) from app.sync_avisos where tipo not in ('existencia_negativa', 'codigo_repetido')") === '0', 'No hay otras alertas (turnos y cobros sin choques)')
  ok(Number(nubeSql('select sum(total) from public.sales where number like \'TA1-%\' or number like \'TA2-%\'')) === 115 * 16 + 100,
    'El total vendido en la nube es la suma exacta de lo vendido en las dos')
} catch (e) {
  failed++
  console.log('FALLO: ' + (e.stack || e))
}
console.log(failed ? `\n${failed} FALLO(S)` : '\nTODO OK')
process.exit(failed ? 1 : 0)

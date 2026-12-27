// Ver e2e/motor_local.sh. Dos copias locales (como dos computadoras con el programa) contra la nube simulada.
import { execFileSync } from 'node:child_process'
import { cpSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { crearBase } from '@/modules/local/base'
import { MotorLocal } from '@/modules/local/motor'
import { Nube, SinNube } from '@/modules/local/nube'

const OUT = process.env.E2E_OUT!
const NUBE = 'http://127.0.0.1:3557'
const nubeSql = (q: string) => execFileSync('psql', ['-At', '-d', 'erp_nube', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim()
const DUENA = { id: 'e2e00000-0000-0000-0000-000000000001', email: 'dueno@e2e.local' }
const CAJERO = { id: 'e2e00000-0000-0000-0000-000000000002', email: 'cajero@e2e.local' }

async function entrar(email: string) {
  const r = await fetch(`${NUBE}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: process.env.E2E_PASSWORD }) })
  return ((await r.json()) as { access_token: string }).access_token
}

const sinInternet: Record<string, boolean> = { A: false, B: false }
const nube = (L: string) => new Nube(NUBE, process.env.E2E_ANON!, (u, o) => (sinInternet[L] ? Promise.reject(new TypeError('fetch failed')) : fetch(u, o)))
const abrir = async (L: string) => MotorLocal.abrir(await crearBase(join(OUT, 'copia' + L)), nube(L))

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
  (select string_agg(code || ':' || coalesce(sync_node_name, ''), ',' order by code) from public.registers)) as h`
const uno = async (m: MotorLocal, q: string) => {
  const r = (await m.db.query<Record<string, unknown>>(q)).rows[0]
  return r ? String(Object.values(r)[0]) : ''
}
const stockMart = `select quantity::text from public.inventory_stock where product_id = (select id from public.products where code = 'MART')`

describe('Copia local dentro del programa (sin servidor)', () => {
  const m: Record<string, MotorLocal> = {}
  let co = '', efe = '', mart = '', base = 0
  const vender = (L: string, quien: typeof DUENA, n: number) => m[L].rpc<{ ok?: boolean }>(quien, 'create_sale', { p_company: co, p_sale: {
    lines: [{ product_id: mart, quantity: n }], payments: [{ method_id: efe, amount: 115 * n }], client_request_id: crypto.randomUUID() } })
  const alDia = async () => { for (let i = 0; i < 2; i++) for (const L of ['A', 'B']) await m[L].sincronizar() }

  it('cada computadora se vincula con la sesión de la dueña y copia todo, sin contraseñas', async () => {
    const tk = await entrar('dueno@e2e.local')
    co = nubeSql('select id from public.companies limit 1')
    base = Number(nubeSql('select count(*) from public.sales'))
    for (const L of ['A', 'B']) {
      m[L] = await abrir(L)
      const v = await m[L].vincular(tk, co, 'PROGRAMA-' + L)
      expect(v.ok).toBe(true)
    }
    expect(nubeSql("select string_agg(name || '=' || numero, ',' order by numero) from app.sync_nodes where status = 'activo'")).toBe('PROGRAMA-A=1,PROGRAMA-B=2')
    for (const L of ['A', 'B']) {
      expect(await uno(m[L], 'select count(*) from public.products')).toBe(nubeSql('select count(*) from public.products'))
      expect(await uno(m[L], 'select count(*) from auth.users')).toBe(nubeSql('select count(*) from auth.users'))
      expect(await uno(m[L], 'select count(*) from auth.users where encrypted_password is not null')).toBe('0')
      expect((await m[L].estado()).numero).toBe(L === 'A' ? 1 : 2)
    }
    efe = await uno(m.A, "select id from public.payment_methods where code = 'EFE'")
    mart = await uno(m.A, "select id from public.products where code = 'MART'")
  })

  it('cada una abre su turno y vende con las mismas reglas de la nube', async () => {
    const caja = (c: string) => uno(m.A, `select id from public.registers where code = '${c}'`)
    const sA = await m.A.rpc<{ ok?: boolean }>(DUENA, 'open_cash_session', { p_register: await caja('CAJA1'), p_opening_amount: 500 })
    const sB = await m.B.rpc<{ ok?: boolean }>(CAJERO, 'open_cash_session', { p_register: await caja('CAJA2'), p_opening_amount: 300 })
    expect(sA?.ok).not.toBe(false)
    expect(sB?.ok).not.toBe(false)
    expect((await vender('A', DUENA, 2))?.ok).toBe(true)
    expect((await vender('B', CAJERO, 3))?.ok).toBe(true)
    expect(await uno(m.A, "select string_agg(number, ',') from public.sales where number like 'TA1-%'")).toBe('TA1-000001')
    expect(await uno(m.B, "select string_agg(number, ',') from public.sales where number like 'TA2-%'")).toBe('TA2-000001')
    // Sin permiso, la copia local rechaza igual que la nube.
    const neg = await m.B.rpc<{ ok?: boolean }>(CAJERO, 'save_product', { p_company: co, p: { code: 'X1', name: 'No permitido' } }).catch((e) => ({ ok: false, e }))
    expect(neg?.ok).toBe(false)
    // La bitácora no se puede borrar tampoco en la copia.
    await expect(m.A.consultar(DUENA, 'delete from public.audit_logs')).rejects.toThrow()
  })

  it('con internet, lo de cada una llega a la nube y a la otra', async () => {
    await alDia()
    expect(nubeSql('select count(*) from public.sales')).toBe(String(base + 2))
    for (const L of ['A', 'B']) expect(await uno(m[L], 'select count(*) from public.sales')).toBe(String(base + 2))
    expect([await uno(m.A, stockMart), await uno(m.B, stockMart), nubeSql(stockMart)].map(Number)).toEqual([7, 7, 7])
    expect((await m.A.estado()).pendientes).toBe(0)
  })

  it('sin internet cada una sigue trabajando y anota lo pendiente', async () => {
    sinInternet.A = sinInternet.B = true
    expect((await vender('A', DUENA, 1))?.ok).toBe(true)
    expect((await vender('B', CAJERO, 2))?.ok).toBe(true)
    await m.A.consultar(DUENA, "update public.customers set name = 'Constructora (cambio sin internet)' where code = 'CONST'")
    await expect(m.A.sincronizar()).rejects.toBeInstanceOf(SinNube)
    const st = await m.A.estado()
    expect(st.pendientes).toBeGreaterThan(0)
    expect(st.error).toBe('Sin conexión con la nube')
    // Mientras tanto, en la nube cambian un producto.
    nubeSql(`select set_config('request.jwt.claim.sub', '${DUENA.id}', false); update public.products set name = 'Martillo de uña 16 oz' where code = 'MART'`)
  })

  it('al volver el internet todo queda igual en la nube y en las dos', async () => {
    sinInternet.A = sinInternet.B = false
    await alDia()
    const h = nubeSql(huella)
    expect(await uno(m.A, huella)).toBe(h)
    expect(await uno(m.B, huella)).toBe(h)
    expect([await uno(m.A, stockMart), await uno(m.B, stockMart), nubeSql(stockMart)].map(Number)).toEqual([4, 4, 4])
    expect(await uno(m.B, "select name from public.customers where code = 'CONST'")).toBe('Constructora (cambio sin internet)')
    expect(await uno(m.A, "select name from public.products where code = 'MART'")).toBe('Martillo de uña 16 oz')
    for (const L of ['A', 'B']) {
      const st = await m[L].estado()
      expect([st.pendientes, st.errores, st.error]).toEqual([0, 0, null])
    }
  })

  it('la copia se conserva al cerrar y abrir el programa', async () => {
    await m.A.db.close()
    m.A = await abrir('A')
    expect((await m.A.estado()).vinculada).toBe(true)
    expect((await vender('A', DUENA, 1))?.ok).toBe(true)
    expect(await uno(m.A, "select max(number) from public.sales where number like 'TA1-%'")).toBe('TA1-000003')
    await alDia()
    expect(nubeSql('select count(*) from public.sales')).toBe(String(base + 5))
    expect(await uno(m.B, huella)).toBe(nubeSql(huella))
  })

  // Respaldo del programa al cerrar = copia de la carpeta de la copia local; restaurar = ponerla de vuelta.
  const respaldar = async (nombre: string) => { await m.A.db.close(); cpSync(join(OUT, 'copiaA'), join(OUT, nombre), { recursive: true }); m.A = await abrir('A') }
  const restaurar = async (nombre: string) => { await m.A.db.close(); rmSync(join(OUT, 'copiaA'), { recursive: true }); cpSync(join(OUT, nombre), join(OUT, 'copiaA'), { recursive: true }); m.A = await abrir('A') }

  it('respaldo restaurado con ventas que no llegaron a la nube: se envían y no se pierden', async () => {
    sinInternet.A = true
    expect((await vender('A', DUENA, 1))?.ok).toBe(true)           // queda solo en esta computadora
    await respaldar('respaldo1')
    expect((await vender('A', DUENA, 1))?.ok).toBe(true)           // esta se pierde con el disco
    await restaurar('respaldo1')
    sinInternet.A = false
    await alDia()
    expect(nubeSql('select count(*) from public.sales')).toBe(String(base + 6))
    expect(await uno(m.A, huella)).toBe(nubeSql(huella))
    expect(await uno(m.B, huella)).toBe(nubeSql(huella))
    expect((await m.A.estado()).pendientes).toBe(0)
  })

  it('respaldo restaurado más viejo que lo que la nube ya tiene: se rehace sin repetir números ni enviar dos veces', async () => {
    await respaldar('respaldo2')
    expect((await vender('A', DUENA, 1))?.ok).toBe(true)
    await alDia()                                                    // esta venta ya llegó a la nube
    const ultimo = nubeSql("select max(number) from public.sales where number like 'TA1-%'")
    const cambios = nubeSql('select count(*) from app.sync_changes')
    await restaurar('respaldo2')                                     // la copia no la tiene
    await alDia()
    expect(await uno(m.A, huella)).toBe(nubeSql(huella))
    expect(nubeSql('select count(*) from public.sales')).toBe(String(base + 7))
    // Nada se volvió a enviar: la nube solo tiene los cambios nuevos de la otra caja (si los hubo).
    expect(Number(nubeSql('select count(*) from app.sync_changes'))).toBe(Number(cambios))
    // La siguiente venta sigue la numeración de la nube, sin repetir.
    expect((await vender('A', DUENA, 1))?.ok).toBe(true)
    const nuevo = await uno(m.A, "select max(number) from public.sales where number like 'TA1-%'")
    expect(nuevo > ultimo).toBe(true)
    await alDia()
    expect(nubeSql('select count(*) from public.sales')).toBe(String(base + 8))
    expect(await uno(m.B, huella)).toBe(nubeSql(huella))
    const st = await m.A.estado()
    expect([st.pendientes, st.errores]).toEqual([0, 0])
  })
})

// ------------------------------------------------ la app sin internet: mismas respuestas que la nube
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { ServidorLocal } from '@/modules/local/servidor'

describe('Sin internet la copia responde igual que la nube', () => {
  let mart0 = ''
  let srv: ServidorLocal, nubeCli: SupabaseClient, localCli: SupabaseClient, tk = '', co = ''
  const ordenar = (v: unknown): unknown => (Array.isArray(v) ? v.map(ordenar) : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, ordenar(x)])) : v)

  it('prepara la copia y los dos clientes', async () => {
    const m = await abrir('C')
    tk = await entrar('dueno@e2e.local')
    co = nubeSql('select id from public.companies limit 1')
    mart0 = nubeSql("select id from public.products where code = 'MART'")
    await m.vincular(tk, co, 'PROGRAMA-C')
    expect(nubeSql("select tipo from app.sync_nodes where name = 'PROGRAMA-C' and status = 'activo'")).toBe('programa')
    srv = await ServidorLocal.crear(m)
    await srv.sesiones.recordar(DUENA.id, DUENA.email, process.env.E2E_PASSWORD!, null)
    const op = { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${tk}` } } }
    nubeCli = createClient(NUBE, process.env.E2E_ANON!, op)
    localCli = createClient('http://copia.local', process.env.E2E_ANON!, { ...op, global: { ...op.global, fetch: (i: RequestInfo | URL, o?: RequestInit) => srv.atender(new Request(i, o)) } })
  })

  const casos: [string, (c: SupabaseClient) => PromiseLike<{ data: unknown; error: unknown; count?: number | null }>][] = [
    ['productos con unidad', (c) => c.from('products').select('id,code,name,product_units(code)').order('code')],
    ['ventas con renglones, pagos y caja', (c) => c.from('sales').select('*, sale_items(*), sale_payments(amount, reference, kind, currency, foreign_amount, exchange_rate, payment_methods(name)), registers(code), accounts_receivable(due_date)').order('number')],
    ['turnos con caja', (c) => c.from('cash_sessions').select('*, registers(code,name)').order('opened_at', { ascending: false })],
    ['kits con pista de llave', (c) => c.from('product_kit_items').select('component_id,quantity,products!product_kit_items_component_id_fkey(code,name)')],
    ['búsqueda con or/ilike', (c) => c.from('customers').select('id,name,tax_id').or('name.ilike.%cons%,code.ilike.%cons%,tax_id.ilike.%cons%').order('name')],
    ['in y not in', (c) => c.from('sales').select('number,status').in('status', ['emitida', 'parcial']).not('number', 'in', '(TA-000001)').order('number')],
    ['is null y rango', (c) => c.from('products').select('code,name,image_url').is('image_url', null).order('code').range(0, 1)],
    ['conteo exacto sin filas', (c) => c.from('sales').select('*', { count: 'exact', head: true })],
    ['conteo exacto con página', (c) => c.from('products').select('code', { count: 'exact' }).order('code').range(1, 2)],
    ['single', (c) => c.from('companies').select('name,legal_name,tax_id,address,phone,logo_url').eq('id', co).single()],
    ['single sin filas (error)', (c) => c.from('companies').select('name').eq('id', '00000000-0000-0000-0000-000000000000').single()],
    ['maybeSingle sin filas', (c) => c.from('companies').select('name').eq('id', '00000000-0000-0000-0000-000000000000').maybeSingle()],
    ['orden con nulos', (c) => c.from('products').select('code').order('image_url', { ascending: false, nullsFirst: false }).order('code')],
    ['gte/lte fechas', (c) => c.from('sales').select('number').gte('created_at', '2020-01-01').lte('created_at', '2100-01-01').order('number')],
    ['bitácora con not in', (c) => c.from('audit_logs').select('action').not('action', 'in', '(login,logout)').order('id').limit(5)],
    ['rpc sin argumentos', (c) => c.rpc('my_context')],
    ['rpc con nulos y números', (c) => c.rpc('pos_products', { p_company: co, p_branch: null, p_query: 'mart', p_list_position: 1, p_limit: 20 })],
    ['rpc con lista de ids', (c) => c.rpc('active_promotions', { p_company: co, p_products: [mart0], p_list_position: 1 })],
    ['rpc de reporte', (c) => c.rpc('receivables_overview', { p_company: co, p_only_overdue: false })],
    ['rpc con error de permiso', (c) => c.rpc('sync_nodes_list', { p_company: '00000000-0000-0000-0000-000000000000' })],
    ['rpc de permisos', (c) => c.rpc('my_permissions', { p_company: co })],
    ['tabla inexistente (error)', (c) => c.from('no_existe').select('*')],
    ['columna inexistente (error)', (c) => c.from('products').select('no_existe')],
  ]
  for (const [nombre, f] of casos) {
    it(nombre, async () => {
      const [n, l] = [await f(nubeCli), await f(localCli)]
      const err = (e: unknown) => (e ? { code: (e as { code?: string }).code } : null)
      expect(ordenar({ data: l.data, error: err(l.error), count: l.count ?? null })).toEqual(ordenar({ data: n.data, error: err(n.error), count: n.count ?? null }))
    })
  }

  it('escrituras directas a tablas (cliente nuevo, cambio y lectura)', async () => {
    const ins = await localCli.from('customers').insert({ company_id: co, code: 'LOCAL1', name: 'Cliente creado sin internet' }).select('id,code,name').single()
    expect(ins.error).toBeNull()
    expect((ins.data as { code: string }).code).toBe('LOCAL1')
    const upd = await localCli.from('customers').update({ phone: '8888-0000' }).eq('code', 'LOCAL1').select('phone')
    expect(upd.data).toEqual([{ phone: '8888-0000' }])
    expect((await srv.motor.estado()).pendientes).toBeGreaterThan(0)
    await srv.motor.sincronizar()
    expect(nubeSql("select name || ' ' || phone from public.customers where code = 'LOCAL1'")).toBe('Cliente creado sin internet 8888-0000')
  })

  it('entrar sin internet: solo quien ya entró aquí, con su contraseña, y hasta 7 días', async () => {
    const pedir = (email: string, password: string) => srv.atender(new Request('http://copia.local/auth/v1/token?grant_type=password',
      { method: 'POST', body: JSON.stringify({ email, password }) })).then(async (r) => ({ status: r.status, j: await r.json() as Record<string, unknown> }))
    const bien = await pedir(DUENA.email, process.env.E2E_PASSWORD!)
    expect(bien.status).toBe(200)
    expect(typeof bien.j.access_token).toBe('string')
    expect((await pedir(DUENA.email, 'otra')).j.error_code).toBe('invalid_credentials')
    expect((await pedir(CAJERO.email, process.env.E2E_PASSWORD!)).j.error_code).toBe('sin_internet_no_conocido')
    // Con la sesión de esta computadora se trabaja igual.
    const cli = createClient('http://copia.local', process.env.E2E_ANON!, { auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${bien.j.access_token}` }, fetch: (i: RequestInfo | URL, o?: RequestInit) => srv.atender(new Request(i, o)) } })
    const p = await cli.rpc('my_permissions', { p_company: co })
    expect(p.error).toBeNull()
    const ren = await srv.atender(new Request('http://copia.local/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: bien.j.refresh_token }) }))
    expect(ren.status).toBe(200)
    await srv.motor.db.exec("update local_srv.sync_estado set ultimo_ok = now() - interval '8 days'")
    const vencido = await pedir(DUENA.email, process.env.E2E_PASSWORD!)
    expect([vencido.j.error_code, String(vencido.j.msg)]).toEqual(['sin_internet_7_dias', expect.stringContaining('más de 7 días')])
    await srv.motor.db.exec('update local_srv.sync_estado set ultimo_ok = now()')
    // La copia nunca recibe las contraseñas de la nube, tampoco cuando cambian.
    nubeSql(`update auth.users set encrypted_password = crypt('Nueva-Clave-2026', gen_salt('bf', 4)) where id = '${CAJERO.id}'`)
    await srv.motor.sincronizar()
    expect(await uno(srv.motor, 'select count(*) from auth.users where encrypted_password is not null')).toBe('0')
    nubeSql(`update auth.users set encrypted_password = crypt('${process.env.E2E_PASSWORD}', gen_salt('bf', 4)) where id = '${CAJERO.id}'`)
  })
})

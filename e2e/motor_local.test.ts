// Ver e2e/motor_local.sh. Dos copias locales (como dos computadoras con el programa) contra la nube simulada.
import { execFileSync } from 'node:child_process'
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
})

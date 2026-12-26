// Responde las peticiones /rest/v1 de la app (las mismas que atiende Supabase con PostgREST)
// desde la copia local. Cubre lo que usa el sistema: lecturas con recursos relacionados
// (embebidos por llave foránea), filtros, orden, paginación y conteo; inserciones,
// actualizaciones, borrados y upsert; y funciones (/rpc). Todo se ejecuta como el
// usuario de la sesión, con RLS: los permisos son los mismos que en la nube.
import type { Transaction } from '@electric-sql/pglite'

export type Columna = { nombre: string; tipo: string }
export type Llave = { nombre: string; tabla: string; cols: string[]; ref: string; refCols: string[] }
export type Esquema = { tablas: Map<string, Map<string, Columna>>; llaves: Llave[]; pk: Map<string, string[]>; unicos: Map<string, string[][]> }

/** Error con la forma de PostgREST. */
export class ErrorRest extends Error {
  readonly status: number
  readonly code: string
  readonly details: string | null
  readonly hint: string | null
  constructor(status: number, code: string, message: string, details: string | null = null, hint: string | null = null) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
    this.hint = hint
  }
}

export async function leerEsquema(tx: Pick<Transaction, 'query'>): Promise<Esquema> {
  const cols = await tx.query<{ t: string; c: string; ty: string }>(`
    select c.relname as t, a.attname as c, format_type(a.atttypid, a.atttypmod) as ty
      from pg_class c join pg_attribute a on a.attrelid = c.oid
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
       and a.attnum > 0 and not a.attisdropped
     order by c.relname, a.attnum`)
  const tablas = new Map<string, Map<string, Columna>>()
  for (const r of cols.rows) {
    if (!tablas.has(r.t)) tablas.set(r.t, new Map())
    tablas.get(r.t)!.set(r.c, { nombre: r.c, tipo: r.ty })
  }
  const fks = await tx.query<{ n: string; t: string; cols: string[]; r: string; rcols: string[] }>(`
    select con.conname as n, c.relname as t, f.relname as r,
           array(select a.attname::text from unnest(con.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n order by k.o) as cols,
           array(select a.attname::text from unnest(con.confkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.n order by k.o) as rcols
      from pg_constraint con join pg_class c on c.oid = con.conrelid join pg_class f on f.oid = con.confrelid
     where con.contype = 'f' and c.relnamespace = 'public'::regnamespace and f.relnamespace = 'public'::regnamespace`)
  const idx = await tx.query<{ t: string; pk: boolean; cols: string[] }>(`
    select c.relname as t, i.indisprimary as pk,
           array(select a.attname::text from unnest(i.indkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.n order by k.o) as cols
      from pg_index i join pg_class c on c.oid = i.indrelid
     where i.indisunique and i.indpred is null and i.indexprs is null and c.relnamespace = 'public'::regnamespace`)
  const unicos = new Map<string, string[][]>()
  for (const r of idx.rows) { if (!unicos.has(r.t)) unicos.set(r.t, []); unicos.get(r.t)!.push(r.cols) }
  const pks = { rows: idx.rows.filter((r) => r.pk) }
  return {
    unicos,
    tablas,
    llaves: fks.rows.map((r) => ({ nombre: r.n, tabla: r.t, cols: r.cols, ref: r.r, refCols: r.rcols })),
    pk: new Map(pks.rows.map((r) => [r.t, r.cols])),
  }
}

const q = (s: string) => `"${s.replace(/"/g, '""')}"`

/** Divide por comas que no estén dentro de paréntesis ni comillas. */
function partir(s: string, sep = ','): string[] {
  const out: string[] = []
  let nivel = 0, comillas = false, actual = ''
  for (const ch of s) {
    if (ch === '"') comillas = !comillas
    if (!comillas) {
      if (ch === '(') nivel++
      if (ch === ')') nivel--
      if (ch === sep && nivel === 0) { out.push(actual); actual = ''; continue }
    }
    actual += ch
  }
  if (actual.length || out.length) out.push(actual)
  return out.map((x) => x.trim()).filter((x) => x.length)
}

type Item =
  | { tipo: 'todo' }
  | { tipo: 'col'; col: string; alias: string; cast?: string }
  | { tipo: 'emb'; nombre: string; alias: string; pista?: string; interno: boolean; items: Item[] }

export function analizarSelect(s: string): Item[] {
  return partir(s || '*').map((it): Item => {
    if (it === '*') return { tipo: 'todo' }
    const par = it.indexOf('(')
    if (par >= 0) {
      if (!it.endsWith(')')) throw new ErrorRest(400, 'PGRST100', `"failed to parse select parameter (${s})"`)
      let cab = it.slice(0, par).trim()
      const dentro = it.slice(par + 1, -1)
      let alias: string | undefined
      const dos = cab.indexOf(':')
      if (dos >= 0) { alias = cab.slice(0, dos); cab = cab.slice(dos + 1) }
      const [nombre, ...mods] = cab.split('!')
      const interno = mods.includes('inner')
      const pista = mods.find((m) => m !== 'inner' && m !== 'left')
      return { tipo: 'emb', nombre, alias: alias ?? nombre, pista, interno, items: analizarSelect(dentro) }
    }
    let alias: string | undefined
    let col = it
    const dos = col.indexOf(':')
    if (dos >= 0 && col[dos + 1] !== ':') { alias = col.slice(0, dos); col = col.slice(dos + 1) }
    let cast: string | undefined
    const cc = col.indexOf('::')
    if (cc >= 0) { cast = col.slice(cc + 2); col = col.slice(0, cc) }
    // Los campos JSON (col->a->>b) no se usan en el sistema.
    return { tipo: 'col', col, alias: alias ?? col, cast }
  })
}

class Constructor {
  params: unknown[] = []
  private n = 0
  readonly esq: Esquema
  constructor(esq: Esquema) { this.esq = esq }
  p(v: unknown) { this.params.push(v); return `$${this.params.length}` }
  alias() { return `t${++this.n}` }

  columnas(tabla: string) {
    const t = this.esq.tablas.get(tabla)
    if (!t) throw new ErrorRest(404, '42P01', `relation "public.${tabla}" does not exist`)
    return t
  }

  col(tabla: string, c: string) {
    const col = this.columnas(tabla).get(c)
    if (!col) throw new ErrorRest(400, '42703', `column ${tabla}.${c} does not exist`)
    return col
  }

  /** Relación para embeber `nombre` dentro de `tabla`. */
  relacion(tabla: string, nombre: string, pista?: string) {
    this.columnas(nombre)
    let cand = [
      ...this.esq.llaves.filter((k) => k.tabla === tabla && k.ref === nombre).map((k) => ({ k, uno: true })),
      ...this.esq.llaves.filter((k) => k.tabla === nombre && k.ref === tabla).map((k) => ({ k, uno: false })),
    ]
    if (pista) cand = cand.filter(({ k }) => k.nombre === pista || k.cols.includes(pista))
    // Autorreferencia (misma tabla en los dos lados): PostgREST la trata como «a uno».
    if (tabla === nombre) cand = cand.filter((x) => x.uno)
    if (!cand.length) throw new ErrorRest(400, 'PGRST200', `Could not find a relationship between '${tabla}' and '${nombre}' in the schema cache`)
    if (cand.length > 1) throw new ErrorRest(300, 'PGRST201', `Could not embed because more than one relationship was found for '${tabla}' and '${nombre}'`)
    const c = cand[0]
    // Uno a uno: la llave de la tabla hija es única (por ejemplo, la cuenta por cobrar de una venta).
    const mismo = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))
    const unico = !c.uno && (this.esq.unicos.get(nombre) ?? []).some((u) => mismo(u, c.k.cols))
    return { ...c, unico }
  }

  /** Expresión jsonb con las columnas pedidas de la fila `a` de `tabla`. */
  objeto(tabla: string, a: string, items: Item[]): string {
    const partes: string[] = []
    let base: string | null = null
    for (const it of items) {
      if (it.tipo === 'todo') { this.columnas(tabla); base = `to_jsonb(${a})`; continue }
      if (it.tipo === 'col') {
        this.col(tabla, it.col)
        partes.push(`${this.p(it.alias)}::text, ${a}.${q(it.col)}${it.cast ? `::${it.cast.replace(/[^a-z0-9_ []/gi, '')}` : ''}`)
        continue
      }
      partes.push(`${this.p(it.alias)}::text, ${this.embebido(tabla, a, it)}`)
    }
    // jsonb_build_object admite hasta 100 argumentos: se arma en trozos.
    const trozos: string[] = []
    for (let i = 0; i < partes.length; i += 40) trozos.push(`jsonb_build_object(${partes.slice(i, i + 40).join(', ')})`)
    const todo = [base, ...trozos].filter(Boolean)
    return todo.length ? todo.join(' || ') : `'{}'::jsonb`
  }

  private unir(k: { k: Llave; uno: boolean }, a: string, b: string) {
    // uno: la fila `a` (hija) apunta a `b` (madre). muchos: `b` (hija) apunta a `a`.
    return k.k.cols.map((c, i) => (k.uno ? `${b}.${q(k.k.refCols[i])} = ${a}.${q(c)}` : `${b}.${q(c)} = ${a}.${q(k.k.refCols[i])}`)).join(' and ')
  }

  embebido(tabla: string, a: string, it: Extract<Item, { tipo: 'emb' }>) {
    const rel = this.relacion(tabla, it.nombre, it.pista)
    const b = this.alias()
    const obj = this.objeto(it.nombre, b, it.items)
    if (rel.uno || rel.unico) return `(select ${obj} from public.${q(it.nombre)} ${b} where ${this.unir(rel, a, b)} limit 1)`
    return `coalesce((select jsonb_agg(${obj}) from public.${q(it.nombre)} ${b} where ${this.unir(rel, a, b)}), '[]'::jsonb)`
  }

  /** Condición para un filtro `col=op.valor` (o un elemento de or=(...)). */
  condicion(tabla: string, a: string, col: string, expr: string): string {
    let negar = false
    let e = expr
    if (e.startsWith('not.')) { negar = true; e = e.slice(4) }
    const punto = e.indexOf('.')
    if (punto < 0) throw new ErrorRest(400, 'PGRST100', `"failed to parse filter (${expr})"`)
    const op = e.slice(0, punto)
    const val = e.slice(punto + 1)
    const c = this.col(tabla, col)
    const ref = `${a}.${q(col)}`
    let sql: string
    const ops: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }
    if (ops[op]) sql = `${ref} ${ops[op]} cast(${this.p(val)} as ${c.tipo})`
    else if (op === 'like' || op === 'ilike') sql = `${ref}::text ${op === 'like' ? 'like' : 'ilike'} ${this.p(val.replace(/\*/g, '%'))}`
    else if (op === 'is') {
      const v = val.toLowerCase()
      if (!['null', 'true', 'false', 'unknown', 'not_null'].includes(v)) throw new ErrorRest(400, 'PGRST100', `"failed to parse filter (${expr})"`)
      sql = v === 'not_null' ? `${ref} is not null` : `${ref} is ${v}`
    } else if (op === 'in') {
      if (!val.startsWith('(') || !val.endsWith(')')) throw new ErrorRest(400, 'PGRST100', `"failed to parse filter (${expr})"`)
      const lista = partir(val.slice(1, -1)).map((x) => (x.startsWith('"') && x.endsWith('"') ? x.slice(1, -1).replace(/\\"/g, '"') : x))
      sql = lista.length ? `${ref} = any(cast(${this.p(lista)} as ${c.tipo}[]))` : 'false'
    } else if (op === 'cs' || op === 'cd' || op === 'ov') {
      const o = op === 'cs' ? '@>' : op === 'cd' ? '<@' : '&&'
      sql = `${ref} ${o} cast(${this.p(val)} as ${c.tipo})`
    } else throw new ErrorRest(400, 'PGRST100', `"failed to parse filter (${expr})"`)
    return negar ? `not (${sql})` : sql
  }

  /** or=(a.eq.1,b.ilike.*x*,and(c.gt.2,d.is.null)) */
  logica(tabla: string, a: string, expr: string, union: 'or' | 'and'): string {
    if (!expr.startsWith('(') || !expr.endsWith(')')) throw new ErrorRest(400, 'PGRST100', `"failed to parse logic tree (${expr})"`)
    const partes = partir(expr.slice(1, -1)).map((p) => {
      const m = /^(not\.)?(and|or)(\(.*\))$/.exec(p)
      if (m) { const s = this.logica(tabla, a, m[3], m[2] as 'or' | 'and'); return m[1] ? `not ${s}` : s }
      const punto = p.indexOf('.')
      return this.condicion(tabla, a, p.slice(0, punto), p.slice(punto + 1))
    })
    return `(${partes.join(` ${union} `) || 'true'})`
  }

  filtros(tabla: string, a: string, params: URLSearchParams) {
    const reservados = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'])
    const conds: string[] = []
    for (const [k, v] of params) {
      if (reservados.has(k)) continue
      if (k === 'or' || k === 'and') { conds.push(this.logica(tabla, a, v, k)); continue }
      if (k === 'not.or' || k === 'not.and') { conds.push(`not ${this.logica(tabla, a, v, k.slice(4) as 'or' | 'and')}`); continue }
      if (k.includes('.')) throw new ErrorRest(400, 'PGRST100', `Los filtros sobre tablas relacionadas no están disponibles sin internet (${k})`)
      conds.push(this.condicion(tabla, a, k, v))
    }
    return conds.length ? conds.join(' and ') : 'true'
  }

  orden(tabla: string, a: string, s: string | null) {
    if (!s) return ''
    return partir(s).map((p) => {
      const [col, ...mods] = p.split('.')
      this.col(tabla, col)
      const dir = mods.includes('desc') ? 'desc' : 'asc'
      const nulos = mods.includes('nullsfirst') ? ' nulls first' : mods.includes('nullslast') ? ' nulls last' : ''
      return `${a}.${q(col)} ${dir}${nulos}`
    }).join(', ')
  }
}

export type Peticion = { metodo: string; ruta: string; params: URLSearchParams; headers: Headers; cuerpo: unknown }
export type Respuesta = { status: number; cuerpo: unknown; headers: Record<string, string> }

const prefer = (h: Headers) => new Set((h.get('prefer') ?? '').split(',').map((x) => x.trim()).filter(Boolean))

function rango(h: Headers, params: URLSearchParams) {
  let limit = params.get('limit') != null ? Number(params.get('limit')) : null
  let offset = params.get('offset') != null ? Number(params.get('offset')) : 0
  const r = /^(\d+)-(\d*)$/.exec(h.get('range') ?? '')
  if (r) { offset = Number(r[1]); if (r[2]) limit = Number(r[2]) - offset + 1 }
  if ((limit != null && (!Number.isFinite(limit) || limit < 0)) || !Number.isFinite(offset) || offset < 0) throw new ErrorRest(400, 'PGRST103', 'Requested range not satisfiable')
  return { limit, offset }
}

function unObjeto(h: Headers, filas: unknown[]): { uno: boolean; valor?: unknown } {
  if (!(h.get('accept') ?? '').includes('application/vnd.pgrst.object')) return { uno: false }
  if (filas.length !== 1) throw new ErrorRest(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned', `The result contains ${filas.length} rows`)
  return { uno: true, valor: filas[0] }
}

/** Atiende una petición a una tabla (no /rpc) dentro de la transacción del usuario. */
export async function atenderTabla(tx: Transaction, esq: Esquema, pet: Peticion): Promise<Respuesta> {
  const tabla = pet.ruta
  const b = new Constructor(esq)
  const a = b.alias()
  const items = analizarSelect(pet.params.get('select') ?? '*')
  const pref = prefer(pet.headers)
  const metodo = pet.metodo.toUpperCase()
  const headers: Record<string, string> = {}

  if (metodo === 'GET' || metodo === 'HEAD') {
    const where = b.filtros(tabla, a, pet.params)
    const paramsFiltro = [...b.params]
    const orden = b.orden(tabla, a, pet.params.get('order'))
    const obj = b.objeto(tabla, a, items)
    const { limit, offset } = rango(pet.headers, pet.params)
    const conteo = [...pref].find((x) => x.startsWith('count='))
    let total: number | null = null
    if (conteo) {
      const r = await tx.query<{ n: number }>(`select count(*)::int as n from public.${q(tabla)} ${a} where ${where}`, paramsFiltro)
      total = r.rows[0].n
    }
    let filas: unknown[] = []
    if (metodo === 'GET') {
      const sql = `select coalesce(jsonb_agg(x.o order by x.n), '[]'::jsonb)::text as r from (
        select ${obj} as o, row_number() over (${orden ? `order by ${orden}` : ''}) as n
          from public.${q(tabla)} ${a} where ${where} ${orden ? `order by ${orden}` : ''}
          ${limit != null ? `limit ${limit}` : ''} offset ${offset}) x`
      filas = JSON.parse((await tx.query<{ r: string }>(sql, b.params)).rows[0].r)
    }
    const fin = total != null ? Math.min(offset + filas.length, total) : offset + filas.length
    headers['content-range'] = `${filas.length ? `${offset}-${fin - 1}` : '*'}/${total ?? '*'}`
    if (metodo === 'HEAD') return { status: 200, cuerpo: null, headers }
    const u = unObjeto(pet.headers, filas)
    return { status: 200, cuerpo: u.uno ? u.valor : filas, headers }
  }

  const representar = pref.has('return=representation')
  const devolver = async (cte: string) => {
    const r = await tx.query<{ r: string }>(`${cte} select coalesce(jsonb_agg(${b.objeto(tabla, 'w', items)}), '[]'::jsonb)::text as r from w`, b.params)
    return JSON.parse(r.rows[0].r) as unknown[]
  }
  const responder = (status: number, filas: unknown[]) => {
    if (!representar) return { status: 204, cuerpo: null, headers }
    const u = unObjeto(pet.headers, filas)
    return { status, cuerpo: u.uno ? u.valor : filas, headers }
  }
  const cols = b.columnas(tabla)

  if (metodo === 'POST') {
    const filas = (Array.isArray(pet.cuerpo) ? pet.cuerpo : [pet.cuerpo]) as Record<string, unknown>[]
    if (!filas.length) return responder(201, [])
    const claves = [...new Set(filas.flatMap((f) => Object.keys(f ?? {})))]
    for (const k of claves) b.col(tabla, k)
    const lista = claves.map(q).join(', ')
    let conflicto = ''
    const fusionar = pref.has('resolution=merge-duplicates'), ignorar = pref.has('resolution=ignore-duplicates')
    if (fusionar || ignorar) {
      const oc = pet.params.get('on_conflict')?.split(',').map((x) => x.trim()) ?? esq.pk.get(tabla) ?? []
      for (const c of oc) b.col(tabla, c)
      const set = claves.filter((k) => !oc.includes(k)).map((k) => `${q(k)} = excluded.${q(k)}`)
      conflicto = `on conflict (${oc.map(q).join(', ')}) ${ignorar || !set.length ? 'do nothing' : `do update set ${set.join(', ')}`}`
    }
    const p = b.p(JSON.stringify(filas))
    const ins = `with w as (insert into public.${q(tabla)} as ${a} (${lista})
      select ${lista} from jsonb_populate_recordset(null::public.${q(tabla)}, cast(${p} as jsonb)) ${conflicto} returning ${a}.*)`
    return responder(201, await devolver(ins))
  }

  if (metodo === 'PATCH') {
    const fila = (pet.cuerpo ?? {}) as Record<string, unknown>
    const claves = Object.keys(fila)
    for (const k of claves) b.col(tabla, k)
    if (!claves.length) return responder(200, [])
    const where = b.filtros(tabla, a, pet.params)
    const p = b.p(JSON.stringify(fila))
    const upd = `with w as (update public.${q(tabla)} ${a} set ${claves.map((k) => `${q(k)} = r.${q(k)}`).join(', ')}
      from jsonb_populate_record(null::public.${q(tabla)}, cast(${p} as jsonb)) r where ${where} returning ${a}.*)`
    return responder(200, await devolver(upd))
  }

  if (metodo === 'DELETE') {
    void cols
    const where = b.filtros(tabla, a, pet.params)
    return responder(200, await devolver(`with w as (delete from public.${q(tabla)} ${a} where ${where} returning ${a}.*)`))
  }
  throw new ErrorRest(405, 'PGRST117', `Unsupported HTTP method: ${metodo}`)
}

/** Estado HTTP de un error de PostgreSQL, como lo da PostgREST. */
export function statusDeError(code: string | undefined, autenticado: boolean) {
  if (!code) return 400
  if (code === '42501') return autenticado ? 403 : 401
  if (code === '23505' || code === '23503') return 409
  if (code === 'P0002' || code === '42P01' || code === '42883' || code === 'PGRST202') return 404
  if (code === '53400') return 500
  if (code.startsWith('08') || code.startsWith('53') || code.startsWith('57')) return 503
  return 400
}

export { unObjeto }

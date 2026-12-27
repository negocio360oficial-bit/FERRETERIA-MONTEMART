// Motor de la copia local: la base de datos de la empresa dentro del programa.
//
// La base madre es la nube (Supabase). Esta copia:
//  - se llena una vez desde la nube (copiar),
//  - en cada ciclo RECIBE lo que cambió en la nube y ENVÍA lo hecho en esta computadora,
//  - ejecuta las mismas funciones de la nube (rpc) cuando no hay internet.
// Es el mismo mecanismo que usaba el servidor de la tienda (servidor/sync.go y copia.go),
// ahora sin servidor: corre dentro del programa.
import type { PGliteInterface, Transaction } from '@electric-sql/pglite'
import { prepararBase } from './esquema'
import { Nube, SinNube } from './nube'

/** Desde aquí empiezan los identificadores numéricos creados en esta computadora. */
export const INICIO_IDS_LOCALES = 1_000_000_000_000
const LOTE_RECIBIR = 500
const LOTE_ENVIAR = 300
const LOTE_COPIA = 1000

export type ConfigLocal = {
  token?: string
  nodo_id?: string
  nodo_nombre?: string
  empresa_id?: string
  empresa_nombre?: string
  numero?: number
  id_base?: number
  copia_inicial?: string
}

export type EstadoLocal = {
  vinculada: boolean
  copia_inicial: string | null
  empresa_id: string | null
  numero: number | null
  nodo_id: string | null
  ultimo_ok: string | null
  ultimo_intento: string | null
  error: string | null
  pendientes: number
  conflictos: number
  errores: number
}

type Vinculo = { ok: boolean; code?: string; message?: string; token?: string; node_id?: string; company_id?: string; company_name?: string; node_name?: string }
type Cambio = { id: number; tabla: string; op: string; pk: unknown; fila: Record<string, unknown> | null }

export type UsuarioLocal = { id: string; email?: string | null }

/** Error de una función ejecutada en la copia local, con la forma de los errores de la API. */
export class ErrorLocal extends Error {
  readonly code?: string
  readonly details?: string
  readonly hint?: string
  constructor(message: string, code?: string, details?: string, hint?: string) {
    super(message)
    this.name = 'ErrorLocal'
    this.code = code
    this.details = details
    this.hint = hint
  }
}

const ident = (s: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new ErrorLocal(`Nombre no válido: ${s}`, '42602')
  return `"${s}"`
}

// Los usuarios llegan a la copia SIN contraseña: el inicio de sesión sin internet usa
// solo la contraseña de quien ya entró en esta computadora (se guarda aparte, cifrada).
const sinClave = (fila: Record<string, unknown> | null) => (fila ? { ...fila, encrypted_password: null } : fila)

export class MotorLocal {
  private cola: Promise<unknown> = Promise.resolve()
  private firmas = new Map<string, { conjunto: boolean; tipos: Map<string, string> }>()

  readonly db: PGliteInterface
  readonly nube: Nube
  private constructor(db: PGliteInterface, nube: Nube) {
    this.db = db
    this.nube = nube
  }

  /** Abre la copia: prepara la base (migraciones pendientes) y queda lista para usarse. */
  static async abrir(db: PGliteInterface, nube: Nube) {
    await prepararBase(db)
    return new MotorLocal(db, nube)
  }

  /** Una cosa a la vez: copiar, sincronizar y las operaciones no se mezclan. */
  private turno<T>(f: () => Promise<T>): Promise<T> {
    const r = this.cola.then(f, f)
    this.cola = r.catch(() => undefined)
    return r
  }

  async config(): Promise<ConfigLocal> {
    const r = await this.db.query<{ clave: string; valor: unknown }>('select clave, valor from local_srv.config')
    return Object.fromEntries(r.rows.map((x) => [x.clave, x.valor])) as ConfigLocal
  }

  private async guardar(c: Partial<ConfigLocal>, tx: Pick<PGliteInterface, 'query'> = this.db) {
    for (const [k, v] of Object.entries(c)) {
      if (v === undefined) await tx.query('delete from local_srv.config where clave = $1', [k])
      else await tx.query('insert into local_srv.config(clave, valor) values ($1, $2::jsonb) on conflict (clave) do update set valor = excluded.valor', [k, JSON.stringify(v)])
    }
  }

  async operacionesSinEnviar(): Promise<number> {
    const r = await this.db.query<{ n: number }>('select local_srv.operaciones_locales()::int as n')
    return r.rows[0].n
  }

  /**
   * Vincula esta computadora con la empresa (lo hace la dueña o un administrador, con su
   * sesión de la nube) y copia todos los datos. Si ya tiene operaciones sin enviar no se
   * vuelve a copiar, para no perderlas.
   */
  vincular(sesion: string, empresa: string, nombre: string, reemplazar = false) {
    return this.turno(async () => {
      const n = await this.operacionesSinEnviar()
      if (n > 0) throw new Error(`Esta computadora tiene ${n} operaciones que aún no están en la nube; no se puede volver a copiar`)
      const v = await this.nube.rpc<Vinculo>('sync_link_programa', { p_company: empresa, p_name: nombre, p_reemplazar: reemplazar }, sesion)
      if (!v.ok || !v.token) throw Object.assign(new Error(v.message || 'La nube no vinculó esta computadora'), { code: v.code })
      await this.guardar({ token: v.token, nodo_id: v.node_id, nodo_nombre: v.node_name, empresa_id: v.company_id, empresa_nombre: v.company_name, copia_inicial: undefined })
      await this.copiarAhora()
      return v
    })
  }

  /** Repite la copia inicial con el vínculo ya guardado (por ejemplo, si se cortó). */
  copiar() {
    return this.turno(() => this.copiarAhora())
  }

  private async copiarAhora(alAvanzar?: (msg: string) => void) {
    const c = await this.config()
    if (!c.token) throw new Error('Esta computadora no está vinculada')
    const start = await this.nube.rpc<{ cursor: number; id_base: number; numero: number }>('sync_start', { p_token: c.token })
    const st = await this.nube.rpc<{ push_local_id?: number | string }>('sync_node_status', { p_token: c.token })
    const recibidos = Number(st.push_local_id ?? 0)
    const idBase = Math.max(Number(start.id_base) || 0, INICIO_IDS_LOCALES)
    const lista = await this.nube.rpc<{ tables: string[] }>('sync_export', { p_token: c.token })
    // Se descarga todo primero y se guarda en una sola transacción: queda la copia completa o nada.
    const datos = new Map<string, unknown[]>()
    let total = 0
    for (const t of lista.tables) {
      const filas: unknown[] = []
      for (let off = 0; ; off += LOTE_COPIA) {
        alAvanzar?.(`Descargando ${t} (${total} filas en total)…`)
        const p = await this.nube.rpc<{ rows: unknown[] }>('sync_export', { p_token: c.token, p_table: t, p_offset: off, p_limit: LOTE_COPIA })
        filas.push(...p.rows)
        total += p.rows.length
        if (p.rows.length < LOTE_COPIA) break
      }
      datos.set(t, filas)
    }
    await this.db.transaction(async (tx) => {
      await tx.exec('set local session_replication_role = replica')
      const tablas = (await tx.query<{ t: string }>("select relname::text as t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")).rows.map((r) => r.t)
      await tx.exec(`truncate ${tablas.map((t) => `public.${ident(t)}`).join(', ')}, auth.users, auth.sessions, storage.objects cascade`)
      for (const t of tablas) {
        const filas = datos.get(t)
        if (!filas?.length) continue
        await tx.query(`insert into public.${ident(t)} overriding system value select * from jsonb_populate_recordset(null::public.${ident(t)}, $1::jsonb)`, [JSON.stringify(filas)])
      }
      const usuarios = (datos.get('_auth_users') ?? []) as Record<string, unknown>[]
      if (usuarios.length) {
        await tx.query(`insert into auth.users(id, email, encrypted_password, raw_user_meta_data, banned_until, created_at)
          select id, email, null, coalesce(raw_user_meta_data, '{}'::jsonb), banned_until, coalesce(created_at, now())
            from jsonb_to_recordset($1::jsonb) as x(id uuid, email text, raw_user_meta_data jsonb, banned_until timestamptz, created_at timestamptz)`,
        [JSON.stringify(usuarios.map(sinClave))])
      }
      await tx.query('select local_srv.separar_secuencias($1)', [idBase])
      await this.identidad(tx, start.numero, c)
      await tx.exec('truncate app.sync_changes, local_srv.sync_conflictos, local_srv.sync_errores, local_srv.imagenes_nube restart identity')
      // Los cambios nuevos se numeran después de los que la nube ya recibió de esta computadora.
      if (recibidos > 0) await tx.query("select setval(pg_get_serial_sequence('app.sync_changes', 'id'), $1)", [recibidos])
      await tx.query('update local_srv.sync_estado set pull_cursor = $1, push_cursor = $2, ultimo_ok = now(), ultimo_error = null', [start.cursor, recibidos])
      await this.guardar({ copia_inicial: new Date().toISOString(), id_base: idBase, numero: start.numero }, tx)
    })
    // Deja las filas recién copiadas «asentadas»: si no, cada consulta posterior las marca
    // una por una y escribe de nuevo media base en el disco.
    await this.db.exec('vacuum (freeze, analyze)')
    return total
  }

  /** Número, id y nombre de esta computadora: con número, la base usa series y turnos propios. */
  private async identidad(tx: Pick<PGliteInterface, 'query'>, numero: number | undefined, c: ConfigLocal) {
    if (!numero || numero <= 0 || !c.nodo_id) return
    await tx.query(`insert into app.sync_local(clave, valor) values ('numero', $1), ('nodo_id', $2), ('nodo_nombre', $3)
      on conflict (clave) do update set valor = excluded.valor where app.sync_local.valor is distinct from excluded.valor`,
    [String(numero), c.nodo_id, c.nodo_nombre ?? ''])
  }

  /**
   * Un ciclo de sincronización: recibe lo de la nube y envía lo de esta computadora.
   * Sin internet falla sin consecuencias: lo hecho sigue anotado y se envía después.
   */
  sincronizar() {
    return this.turno(async () => {
      const c = await this.config()
      if (!c.token) return
      try {
        // La copia inicial se cortó (se cerró el programa a medias, se fue el internet): se repite.
        if (!c.copia_inicial) { await this.copiarAhora(); return }
        if (await this.identidadNube(c) === 'recopiada') return
        await this.recibir(c.token)
        await this.enviar(c.token)
        // Lo enviado hace más de 7 días ya no hace falta.
        await this.db.exec(`delete from app.sync_changes
          where id <= (select push_cursor from local_srv.sync_estado) and capturado < now() - interval '7 days'`)
        await this.db.exec('update local_srv.sync_estado set ultimo_ok = now(), ultimo_intento = now(), ultimo_error = null')
      } catch (e) {
        const msg = e instanceof SinNube ? 'Sin conexión con la nube'
          : /no vinculado o revocado/i.test((e as Error).message) ? 'La nube ya no reconoce esta computadora (fue revocada)'
            : (e as Error).message
        await this.db.query('update local_srv.sync_estado set ultimo_intento = now(), ultimo_error = $1', [msg])
        throw e
      }
    })
  }

  private async identidadNube(c: ConfigLocal): Promise<'recopiada' | undefined> {
    const st = await this.nube.rpc<{ numero?: number; push_local_id?: number | string }>('sync_node_status', { p_token: c.token })
    let numero = c.numero ?? 0
    if (!numero && st.numero && st.numero > 0) {
      numero = st.numero
      await this.guardar({ numero })
    }
    await this.identidad(this.db, numero, c)
    return this.revisarRespaldo(Number(st.push_local_id ?? 0))
  }

  /**
   * La nube anota hasta qué cambio recibió de esta computadora. Si la copia dice haber
   * enviado menos, es un respaldo restaurado (o se perdió la respuesta de un envío):
   *  - si la copia tiene todos esos cambios, solo se adelanta el contador (nada se envía dos veces);
   *  - si es más vieja que lo que la nube ya recibió, se rehace desde la nube: lo que tenía
   *    ya está allá, y así no se repiten números de ticket ni se pisan datos más nuevos.
   */
  private async revisarRespaldo(recibidos: number): Promise<'recopiada' | undefined> {
    if (!(recibidos > 0)) return
    const r = (await this.db.query<{ cur: string; ult: string }>(`select push_cursor::text as cur,
        coalesce(pg_sequence_last_value(pg_get_serial_sequence('app.sync_changes', 'id')::regclass), 0)::text as ult
      from local_srv.sync_estado`)).rows[0]
    if (recibidos <= Number(r.cur)) return
    if (Number(r.ult) >= recibidos) {
      await this.db.query('update local_srv.sync_estado set push_cursor = $1', [recibidos])
      return
    }
    await this.copiarAhora()
    return 'recopiada'
  }

  private async recibir(token: string) {
    for (let i = 0; i < 100; i++) {
      const cursor = Number((await this.db.query<{ c: string }>('select pull_cursor::text as c from local_srv.sync_estado')).rows[0].c)
      const res = await this.nube.rpc<{ changes: Cambio[]; cursor: number; more: boolean }>('sync_pull',
        { p_token: token, p_after: cursor, p_limit: LOTE_RECIBIR, p_propios: false })
      if (res.cursor <= cursor && !res.more) return
      const cambios = res.changes.map((c) => (c.tabla === '_auth_users' ? { ...c, fila: sinClave(c.fila) } : c))
      await this.db.transaction(async (tx) => {
        // Sin disparadores ni revisión de llaves: la fila llega tal como quedó en la nube.
        await tx.exec('set local session_replication_role = replica')
        await tx.query('select local_srv.sync_aplicar_nube($1::jsonb)', [JSON.stringify(cambios)])
        await tx.query('update local_srv.sync_estado set pull_cursor = $1', [res.cursor])
      })
      if (!res.more) return
    }
  }

  private async enviar(token: string) {
    for (let i = 0; i < 200; i++) {
      const r = await this.db.transaction(async (tx) => {
        await tx.query('select app.sync_read_lock()')
        return (await tx.query<{ lote: string; hasta: string | null; n: number }>(`
          select coalesce(json_agg(json_build_object('id', id, 'tabla', tabla, 'op', op, 'pk', pk, 'fila', fila) order by id), '[]')::text as lote,
                 max(id)::text as hasta, count(*)::int as n
            from (select * from app.sync_changes where id > (select push_cursor from local_srv.sync_estado) order by id limit $1) x`, [LOTE_ENVIAR])).rows[0]
      })
      if (!r.n || r.hasta == null) return
      const res = await this.nube.rpc<{ aplicados: number; errores?: { id: number; error: string }[] }>('sync_push',
        { p_token: token, p_changes: JSON.parse(r.lote) })
      await this.db.transaction(async (tx) => {
        for (const e of res.errores ?? []) {
          await tx.query(`insert into local_srv.sync_errores(direccion, cambio_id, tabla, pk, error)
            select 'tienda a nube', c.id, c.tabla, c.pk, $2 from app.sync_changes c where c.id = $1`, [e.id, e.error])
        }
        await tx.query('update local_srv.sync_estado set push_cursor = $1', [r.hasta])
      })
      if (r.n < LOTE_ENVIAR) return
    }
  }

  /** Fotos que usan los productos de la copia (para guardarlas y verlas sin internet). */
  async rutasFotos(): Promise<string[]> {
    const r = await this.db.query<{ p: string }>(`select distinct image_url as p from public.products where coalesce(image_url, '') <> ''`)
    return r.rows.map((x) => x.p)
  }

  async estado(): Promise<EstadoLocal> {
    const c = await this.config()
    const r = (await this.db.query<{ ok: string | null; intento: string | null; error: string | null; pend: number; conf: number; err: number }>(`
      select to_json(e.ultimo_ok) #>> '{}' as ok, to_json(e.ultimo_intento) #>> '{}' as intento, e.ultimo_error as error, local_srv.operaciones_locales()::int as pend,
             (select count(*)::int from local_srv.sync_conflictos) as conf, (select count(*)::int from local_srv.sync_errores) as err
        from local_srv.sync_estado e`)).rows[0]
    return {
      vinculada: !!c.token, copia_inicial: c.copia_inicial ?? null, empresa_id: c.empresa_id ?? null, numero: c.numero ?? null, nodo_id: c.nodo_id ?? null,
      ultimo_ok: r.ok, ultimo_intento: r.intento, error: r.error, pendientes: r.pend, conflictos: r.conf, errores: r.err,
    }
  }

  /** Elige la versión de la función según los nombres de los argumentos (como PostgREST) y da sus tipos. */
  private async firma(tx: Transaction, nombre: string, claves: string[]) {
    const clave = nombre + '(' + [...claves].sort().join(',') + ')'
    const guardada = this.firmas.get(clave)
    if (guardada) return guardada
    const r = await tx.query<{ s: boolean; d: number; nombres: string[] | null; tipos: string[] }>(`
      select p.proretset as s, p.pronargdefaults as d,
             case when p.proargnames is not null then
               (select array_agg(x.n order by x.o) from unnest(p.proargnames, coalesce(p.proargmodes, array_fill('i'::"char", array[cardinality(p.proargnames)])))
                  with ordinality x(n, m, o) where x.m in ('i', 'b', 'v')) end as nombres,
             array(select format_type(u.t, null) from unnest(p.proargtypes) with ordinality u(t, o) order by u.o) as tipos
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1`, [nombre])
    const sirve = r.rows.filter((f) => {
      const nombres = f.nombres ?? []
      const obligatorios = nombres.slice(0, nombres.length - f.d)
      return claves.every((k) => nombres.includes(k)) && obligatorios.every((k) => claves.includes(k))
    }).sort((a, b) => (a.nombres?.length ?? 0) - (b.nombres?.length ?? 0))
    if (!sirve.length) {
      throw new ErrorLocal(`Could not find the function public.${nombre}(${[...claves].sort().join(', ')}) in the schema cache`, 'PGRST202')
    }
    const f = sirve[0]
    const tipos = new Map((f.nombres ?? []).map((n, i) => [n, f.tipos[i]]))
    const firma = { conjunto: f.s, tipos }
    this.firmas.set(clave, firma)
    return firma
  }

  /**
   * Ejecuta una función pública en la copia local como el usuario dado, con los mismos
   * permisos y reglas que en la nube (rol authenticated, auth.uid() = usuario, RLS).
   * Devuelve el resultado como lo daría la API.
   */
  rpc<T = unknown>(usuario: UsuarioLocal | null, nombre: string, args: Record<string, unknown> = {}) {
    return this.turno(async () => {
      const claves = Object.keys(args).filter((k) => args[k] !== undefined)
      try {
        return await this.db.transaction(async (tx) => {
          const { conjunto, tipos } = await this.firma(tx, nombre, claves)
          const valores = claves.map((k) => {
            const v = args[k], t = tipos.get(k)!
            if (v === null) return null
            if (t === 'jsonb' || t === 'json') return JSON.stringify(v)
            if (t.endsWith('[]') && Array.isArray(v)) return v.map((x) => (x !== null && typeof x === 'object' ? JSON.stringify(x) : x))
            return typeof v === 'object' ? JSON.stringify(v) : String(v)
          })
          await this.comoUsuario(tx, usuario)
          const llamada = `public.${ident(nombre)}(${claves.map((k, i) => `${ident(k)} => $${i + 1}::${tipos.get(k)}`).join(', ')})`
          const r = await tx.query<{ r: string | null }>(`select to_jsonb(x)::text as r from ${llamada} x`, valores)
          const filas = r.rows.map((f) => (f.r == null ? null : JSON.parse(f.r)))
          // Una función escalar devuelve un objeto {nombre_funcion: valor}: se entrega el valor.
          const escalar = (f: unknown) => (f && typeof f === 'object' && !Array.isArray(f) && Object.keys(f).length === 1 && nombre in (f as object) ? (f as Record<string, unknown>)[nombre] : f)
          return (conjunto ? filas.map(escalar) : escalar(filas[0] ?? null)) as T
        })
      } catch (e) {
        if (e instanceof ErrorLocal) throw e
        const x = e as { message: string; code?: string; detail?: string; hint?: string }
        throw new ErrorLocal(x.message, x.code, x.detail, x.hint)
      }
    })
  }

  /** Dentro de la transacción actúa como el usuario (o como anónimo). */
  async comoUsuario(tx: Transaction, usuario: UsuarioLocal | null) {
    const claims = usuario ? { sub: usuario.id, email: usuario.email ?? undefined, role: 'authenticated', aud: 'authenticated' } : { role: 'anon' }
    await tx.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true), set_config('request.jwt.claim.role', $3, true)",
      [JSON.stringify(claims), usuario?.id ?? '', claims.role])
    await tx.exec(`set local role ${usuario ? 'authenticated' : 'anon'}`)
  }

  /** Ejecuta `f` en una transacción como el usuario (una operación a la vez). */
  enTransaccion<T>(usuario: UsuarioLocal | null, f: (tx: Transaction) => Promise<T>) {
    return this.turno(() => this.db.transaction(async (tx) => {
      await this.comoUsuario(tx, usuario)
      return f(tx)
    }))
  }

  /** Consulta directa como el usuario (para pruebas y para la capa de datos de la etapa 2). */
  consultar<T>(usuario: UsuarioLocal | null, sql: string, params: unknown[] = []) {
    return this.turno(() => this.db.transaction(async (tx) => {
      await this.comoUsuario(tx, usuario)
      return (await tx.query<T>(sql, params)).rows
    }))
  }
}

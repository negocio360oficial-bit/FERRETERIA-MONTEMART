// Inicio de sesión sin internet.
//
// La copia NO tiene las contraseñas de la nube. Cuando alguien entra CON internet en
// esta computadora, se guarda aquí una huella de su contraseña (PBKDF2-SHA256 con sal
// propia, no la contraseña) y su token de renovación de la nube. Sin internet:
//  - entra quien ya entró antes en esta computadora, con esa misma contraseña;
//  - solo si la copia se puso al día con la nube en los últimos 7 días (así un usuario
//    dado de baja o una contraseña cambiada no sirven indefinidamente).
// Los tokens que se emiten sin internet los firma esta computadora (iss montemart-local)
// y solo los acepta ella misma; al volver el internet la app los cambia por los de la nube.
import type { PGliteInterface } from '@electric-sql/pglite'

export const LIMITE_DIAS_SIN_INTERNET = 7
export const MSG_LIMITE = `Esta computadora lleva más de ${LIMITE_DIAS_SIN_INTERNET} días sin conectarse a internet. Conéctela a internet un momento para que se ponga al día (así se aplican los cambios de usuarios y contraseñas) y vuelva a entrar. Lo vendido no se pierde.`
const ITERACIONES = 210_000
const DURACION_TOKEN = 3600

const enc = new TextEncoder()
const b64u = (b: ArrayBuffer | Uint8Array) => {
  const bytes = b instanceof Uint8Array ? b : new Uint8Array(b)
  let s = ''
  for (const x of bytes) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const deB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))
const aleatorio = (n: number) => b64u(crypto.getRandomValues(new Uint8Array(n)))

export class ErrorAuth extends Error {
  readonly status: number
  readonly codigo: string
  constructor(status: number, codigo: string, msg: string) {
    super(msg)
    this.status = status
    this.codigo = codigo
  }
}

async function huella(password: string, sal: string, iter: number) {
  const k = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: deB64u(sal), iterations: iter }, k, 256)
  return b64u(bits)
}

function igual(a: string, b: string) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

export type Claims = { sub: string; email?: string; role: string; exp: number; iss?: string; session_id?: string }

/** Lee el contenido de un JWT sin verificarlo (para saber de quién es y si es de esta computadora). */
export function leerToken(tok: string | null | undefined): Claims | null {
  if (!tok) return null
  const p = tok.split('.')
  if (p.length !== 3) return null
  try { return JSON.parse(new TextDecoder().decode(deB64u(p[1]))) as Claims } catch { return null }
}
export const esTokenLocal = (tok: string | null | undefined) => leerToken(tok)?.iss === 'montemart-local'

export class Sesiones {
  private readonly db: PGliteInterface
  private secreto: CryptoKey | null = null
  constructor(db: PGliteInterface) { this.db = db }

  static async preparar(db: PGliteInterface) {
    await db.exec(`
      create table if not exists local_srv.credenciales (
        user_id uuid primary key, email text not null, sal text, huella text, iteraciones int,
        refresh_nube text, actualizado timestamptz not null default now());
      create unique index if not exists ux_credenciales_email on local_srv.credenciales(lower(email));
      create table if not exists local_srv.sesiones_locales (
        refresh text primary key, user_id uuid not null, creada timestamptz not null default now());
      revoke all on local_srv.credenciales, local_srv.sesiones_locales from public, anon, authenticated;`)
    return new Sesiones(db)
  }

  private async clave() {
    if (this.secreto) return this.secreto
    let s = (await this.db.query<{ v: string }>("select valor #>> '{}' as v from local_srv.config where clave = 'secreto_tokens'")).rows[0]?.v
    if (!s) {
      s = aleatorio(32)
      await this.db.query("insert into local_srv.config(clave, valor) values ('secreto_tokens', to_jsonb($1::text)) on conflict do nothing", [s])
      s = (await this.db.query<{ v: string }>("select valor #>> '{}' as v from local_srv.config where clave = 'secreto_tokens'")).rows[0].v
    }
    this.secreto = await crypto.subtle.importKey('raw', deB64u(s), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
    return this.secreto
  }

  /** Guarda (o actualiza) la huella de la contraseña y la sesión de la nube de quien entró con internet. */
  async recordar(userId: string, email: string, password: string | null, refreshNube: string | null) {
    let sal: string | null = null, h: string | null = null
    if (password) { sal = aleatorio(16); h = await huella(password, sal, ITERACIONES) }
    await this.db.query(`insert into local_srv.credenciales(user_id, email, sal, huella, iteraciones, refresh_nube)
        values ($1, lower($2), $3, $4, $5, $6)
      on conflict (user_id) do update set email = excluded.email,
        sal = coalesce(excluded.sal, local_srv.credenciales.sal), huella = coalesce(excluded.huella, local_srv.credenciales.huella),
        iteraciones = coalesce(excluded.iteraciones, local_srv.credenciales.iteraciones),
        refresh_nube = coalesce(excluded.refresh_nube, local_srv.credenciales.refresh_nube), actualizado = now()`,
    [userId, email, sal, h, password ? ITERACIONES : null, refreshNube])
  }

  async olvidarRefresh(userId: string) {
    await this.db.query('update local_srv.credenciales set refresh_nube = null where user_id = $1', [userId])
  }

  /** ¿La copia se puso al día con la nube en los últimos 7 días? */
  async vigente() {
    const r = (await this.db.query<{ ok: boolean }>(`select coalesce(ultimo_ok > now() - make_interval(days => $1), true) as ok from local_srv.sync_estado`, [LIMITE_DIAS_SIN_INTERNET])).rows[0]
    return r?.ok ?? true
  }

  private async firmar(c: Record<string, unknown>) {
    const cab = b64u(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
    const cuerpo = b64u(enc.encode(JSON.stringify(c)))
    const firma = await crypto.subtle.sign('HMAC', await this.clave(), enc.encode(`${cab}.${cuerpo}`))
    return `${cab}.${cuerpo}.${b64u(firma)}`
  }

  /** Verifica un token emitido por esta computadora (firma y vencimiento). */
  async verificarLocal(tok: string): Promise<Claims | null> {
    const p = tok.split('.')
    if (p.length !== 3) return null
    const ok = await crypto.subtle.verify('HMAC', await this.clave(), deB64u(p[2]), enc.encode(`${p[0]}.${p[1]}`))
    const c = leerToken(tok)
    if (!ok || !c || c.iss !== 'montemart-local' || c.exp < Date.now() / 1000) return null
    return c
  }

  private async usuario(userId: string) {
    const r = (await this.db.query<{ id: string; email: string; meta: Record<string, unknown>; banned: string | null; creado: string; activo: boolean }>(`
      select u.id::text, coalesce(u.email, '') as email, coalesce(u.raw_user_meta_data, '{}'::jsonb) as meta,
             u.banned_until::text as banned, coalesce(u.created_at, now())::text as creado,
             (u.banned_until is null or u.banned_until < now()) as activo
        from auth.users u where u.id = $1`, [userId])).rows[0]
    return r ?? null
  }

  userJson(u: { id: string; email: string; meta: Record<string, unknown>; creado: string }) {
    const ts = new Date(u.creado).toISOString()
    return {
      id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, phone: '',
      email_confirmed_at: ts, confirmed_at: ts, last_sign_in_at: new Date().toISOString(),
      app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: u.meta,
      identities: [], created_at: ts, updated_at: ts, is_anonymous: false,
    }
  }

  private async sesion(userId: string, refresh: string) {
    const u = await this.usuario(userId)
    if (!u || !u.activo) throw new ErrorAuth(400, 'user_banned', 'Este usuario no puede entrar (fue dado de baja)')
    const ahora = Math.floor(Date.now() / 1000)
    const access = await this.firmar({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', iat: ahora, exp: ahora + DURACION_TOKEN,
      iss: 'montemart-local', session_id: refresh.slice(0, 16), app_metadata: { provider: 'email' }, user_metadata: u.meta })
    return { access_token: access, token_type: 'bearer', expires_in: DURACION_TOKEN, expires_at: ahora + DURACION_TOKEN, refresh_token: refresh, user: this.userJson(u) }
  }

  /** Entrar sin internet con usuario y contraseña. */
  async entrar(email: string, password: string) {
    const c = (await this.db.query<{ user_id: string; sal: string | null; huella: string | null; iteraciones: number | null; refresh_nube: string | null }>(
      'select user_id::text, sal, huella, iteraciones, refresh_nube from local_srv.credenciales where lower(email) = lower($1)', [email.trim()])).rows[0]
    if (!c?.huella || !c.sal || !c.iteraciones) {
      throw new ErrorAuth(400, 'sin_internet_no_conocido', 'Sin internet solo pueden entrar los usuarios que ya entraron antes en esta computadora. Conéctese a internet para entrar por primera vez.')
    }
    if (!igual(await huella(password, c.sal, c.iteraciones), c.huella)) throw new ErrorAuth(400, 'invalid_credentials', 'Invalid login credentials')
    if (!(await this.vigente())) throw new ErrorAuth(400, 'sin_internet_7_dias', MSG_LIMITE)
    // Se conserva el token de renovación de la nube: al volver el internet, la sesión sigue sin pedir la contraseña.
    let refresh = c.refresh_nube
    if (!refresh) {
      refresh = 'local-' + aleatorio(24)
      await this.db.query('insert into local_srv.sesiones_locales(refresh, user_id) values ($1, $2)', [refresh, c.user_id])
    }
    return this.sesion(c.user_id, refresh)
  }

  /** Renovar la sesión sin internet (con el token de renovación que tiene la app). */
  async renovar(refresh: string) {
    if (!(await this.vigente())) throw new ErrorAuth(400, 'sin_internet_7_dias', MSG_LIMITE)
    const r = (await this.db.query<{ user_id: string }>(`
      select user_id::text from local_srv.credenciales where refresh_nube = $1
      union all select user_id::text from local_srv.sesiones_locales where refresh = $1 limit 1`, [refresh])).rows[0]
    if (!r) throw new ErrorAuth(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found')
    return this.sesion(r.user_id, refresh)
  }

  async usuarioDeToken(tok: string) {
    const c = await this.verificarLocal(tok)
    const u = c ? await this.usuario(c.sub) : null
    return u ? this.userJson(u) : null
  }

  async salir(refresh: string | null) {
    if (refresh) await this.db.query('delete from local_srv.sesiones_locales where refresh = $1', [refresh])
  }
}

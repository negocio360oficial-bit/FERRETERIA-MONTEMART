// Atiende sin internet las mismas peticiones que la app le hace a Supabase
// (/rest/v1, /rest/v1/rpc, /auth/v1), usando la copia local. Lo que solo existe
// en la nube (fotos nuevas, funciones del servidor, recuperar contraseña) responde
// con un mensaje claro de que hace falta internet.
import { atenderTabla, ErrorRest, leerEsquema, statusDeError, unObjeto, type Esquema } from './postgrest'
import { ErrorLocal, type MotorLocal, type UsuarioLocal } from './motor'
import { ErrorAuth, esTokenLocal, leerToken, Sesiones } from './sesiones'

const json = (status: number, cuerpo: unknown, headers: Record<string, string> = {}) =>
  new Response(cuerpo === null || status === 204 ? null : JSON.stringify(cuerpo), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  })

const errAuth = (status: number, codigo: string, msg: string) =>
  json(status, { code: status, error_code: codigo, msg, error: codigo, error_description: msg })

export const MSG_NECESITA_INTERNET = 'Esto necesita internet. Lo demás del sistema sigue funcionando sin conexión.'

const depurar = () => { try { return typeof localStorage !== 'undefined' && localStorage.getItem('montemart.depurar_copia') === '1' } catch { return false } }

export class ServidorLocal {
  readonly motor: MotorLocal
  readonly sesiones: Sesiones
  private esquema: Promise<Esquema> | null = null
  /** Se llama después de cada operación que cambia datos (para enviarla pronto a la nube). */
  alCambiar: () => void = () => {}

  constructor(motor: MotorLocal, sesiones: Sesiones) {
    this.motor = motor
    this.sesiones = sesiones
  }

  static async crear(motor: MotorLocal) {
    return new ServidorLocal(motor, await Sesiones.preparar(motor.db))
  }

  private leerEsquema() {
    this.esquema ??= this.motor.db.transaction((tx) => leerEsquema(tx))
    return this.esquema
  }

  /** Usuario de la petición: token emitido aquí (verificado) o token de la nube vigente de alguien que ya entró aquí. */
  private async usuario(headers: Headers): Promise<UsuarioLocal | null> {
    const h = headers.get('authorization') ?? ''
    const tok = h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : ''
    if (!tok) return null
    if (esTokenLocal(tok)) {
      const c = await this.sesiones.verificarLocal(tok)
      if (!c) throw new ErrorRest(401, 'PGRST301', 'JWT expired')
      return { id: c.sub, email: c.email }
    }
    const c = leerToken(tok)
    if (!c || c.role !== 'authenticated' || !c.sub) return null // clave pública (anónimo)
    const conocido = (await this.motor.db.query('select 1 from local_srv.credenciales where user_id = $1', [c.sub])).rows.length > 0
    if (!conocido) throw new ErrorRest(401, 'PGRST301', 'Sesión no reconocida en esta computadora: vuelva a iniciar sesión')
    return { id: c.sub, email: c.email }
  }

  async atender(req: Request): Promise<Response> {
    // Para revisar problemas en una computadora: localStorage «montemart.depurar_copia» = 1.
    if (depurar()) {
      const t0 = performance.now()
      const etiqueta = `${req.method} ${new URL(req.url).pathname.replace(/^.*\/v1\//, '')}`
      console.info('[copia] →', etiqueta)
      const r = await this.atender2(req)
      console.info('[copia] ←', etiqueta, r.status, `${Math.round(performance.now() - t0)} ms`, r.status >= 400 ? await r.clone().text() : '')
      return r
    }
    return this.atender2(req)
  }

  private async atender2(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const ruta = url.pathname.replace(/^.*?\/(rest|auth|storage|functions)\/v1\//, '$1/')
    try {
      if (ruta.startsWith('auth/')) return await this.auth(req, url, ruta.slice(5))
      if (ruta.startsWith('rest/')) return await this.rest(req, url, ruta.slice(5))
      return json(503, { message: MSG_NECESITA_INTERNET, statusCode: '503', error: 'sin_internet' })
    } catch (e) {
      if (e instanceof ErrorRest) return json(e.status, { code: e.code, message: e.message, details: e.details, hint: e.hint })
      if (e instanceof ErrorAuth) return errAuth(e.status, e.codigo, e.message)
      const x = e as { message?: string; code?: string; details?: string; hint?: string }
      return json(statusDeError(x.code, true), { code: x.code ?? 'XX000', message: x.message ?? String(e), details: x.details ?? null, hint: x.hint ?? null })
    }
  }

  private async cuerpo(req: Request) {
    const t = req.method === 'GET' || req.method === 'HEAD' ? '' : await req.text()
    if (!t) return null
    try { return JSON.parse(t) } catch { throw new ErrorRest(400, 'PGRST102', 'Empty or invalid json') }
  }

  private async rest(req: Request, url: URL, ruta: string) {
    const usuario = await this.usuario(req.headers)
    const cuerpo = await this.cuerpo(req)
    if (ruta.startsWith('rpc/')) {
      const nombre = ruta.slice(4)
      const args = req.method === 'GET' ? Object.fromEntries(url.searchParams) : ((cuerpo ?? {}) as Record<string, unknown>)
      try {
        const r = await this.motor.rpc(usuario, nombre, args)
        this.alCambiar()
        if (Array.isArray(r)) { const u = unObjeto(req.headers, r); if (u.uno) return json(200, u.valor) }
        return json(200, r)
      } catch (e) {
        if (e instanceof ErrorLocal) throw new ErrorRest(statusDeError(e.code, !!usuario), e.code ?? 'XX000', e.message, e.details ?? null, e.hint ?? null)
        throw e
      }
    }
    const esquema = await this.leerEsquema()
    const r = await this.motor.enTransaccion(usuario, (tx) => atenderTabla(tx, esquema, {
      metodo: req.method, ruta: decodeURIComponent(ruta), params: url.searchParams, headers: req.headers, cuerpo,
    }))
    if (req.method !== 'GET' && req.method !== 'HEAD') this.alCambiar()
    return json(r.status, r.cuerpo, r.headers)
  }

  private async auth(req: Request, url: URL, ruta: string) {
    const cuerpo = (await this.cuerpo(req)) as Record<string, string> | null
    if (ruta === 'token') {
      const tipo = url.searchParams.get('grant_type')
      if (tipo === 'password') return json(200, await this.sesiones.entrar(String(cuerpo?.email ?? ''), String(cuerpo?.password ?? '')))
      if (tipo === 'refresh_token') return json(200, await this.sesiones.renovar(String(cuerpo?.refresh_token ?? '')))
      return errAuth(400, 'sin_internet', MSG_NECESITA_INTERNET)
    }
    if (ruta === 'user' && req.method === 'GET') {
      const h = req.headers.get('authorization') ?? ''
      const tok = h.slice(7).trim()
      const u = esTokenLocal(tok) ? await this.sesiones.usuarioDeToken(tok) : null
      if (u) return json(200, u)
      const c = leerToken(tok)
      if (c?.sub) {
        const r = (await this.motor.db.query<{ id: string; email: string; meta: Record<string, unknown>; creado: string }>(
          "select u.id::text, coalesce(u.email, '') as email, coalesce(u.raw_user_meta_data, '{}'::jsonb) as meta, coalesce(u.created_at, now())::text as creado from auth.users u where u.id = $1", [c.sub])).rows[0]
        if (r) return json(200, this.sesiones.userJson(r))
      }
      return errAuth(401, 'bad_jwt', 'Sesión no válida')
    }
    if (ruta === 'logout') {
      await this.sesiones.salir(null)
      return json(204, null)
    }
    if (ruta === 'user' && req.method === 'PUT') return errAuth(400, 'sin_internet', 'Para cambiar la contraseña hace falta internet')
    if (ruta === 'recover') return errAuth(400, 'sin_internet', 'Para recuperar la contraseña hace falta internet')
    if (ruta === 'health') return json(200, { name: 'montemart-local' })
    return errAuth(400, 'sin_internet', MSG_NECESITA_INTERNET)
  }
}

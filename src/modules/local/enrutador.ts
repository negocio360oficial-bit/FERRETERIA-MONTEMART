// Decide, en cada petición a Supabase, si va a la nube o a la copia local.
//  - Sin copia activada en esta computadora: siempre a la nube (como siempre).
//  - Sin internet: a la copia (se trabaja con todo el sistema).
//  - Con internet pero con operaciones de esta computadora aún sin enviar: lecturas y
//    escrituras a la copia, para no ver datos atrasados; se envían en segundos.
//  - Con internet y todo enviado: a la nube. Si la conexión se cae en medio de una
//    lectura, se responde con la copia. Una escritura que se cortó NO se repite sola
//    (podría haber llegado a la nube): la app muestra el error y la persona revisa.
// También guarda, al entrar con internet, lo necesario para entrar después sin internet.
import { isOnline } from '@/modules/offline/connectivity'
import { esTokenLocal, leerToken } from './sesiones'
import { activacion, obtenerServidor, pendientes } from './servicio'

const bearer = (h: Headers) => {
  const v = h.get('authorization') ?? ''
  return v.toLowerCase().startsWith('bearer ') ? v.slice(7).trim() : ''
}

async function recordar(req: Request, res: Response) {
  try {
    const url = new URL(req.url)
    if (!url.pathname.endsWith('/auth/v1/token')) return
    const tipo = url.searchParams.get('grant_type')
    const cuerpo = (await res.json()) as { refresh_token?: string; user?: { id: string; email?: string } }
    if (!cuerpo.user?.id || !cuerpo.user.email) return
    const pedido = tipo === 'password' ? ((await req.json()) as { password?: string }) : null
    const srv = await obtenerServidor()
    await srv.sesiones.recordar(cuerpo.user.id, cuerpo.user.email, pedido?.password ?? null, cuerpo.refresh_token ?? null)
  } catch (e) {
    console.warn('No se pudo guardar el acceso sin internet:', (e as Error).message)
  }
}

export function enrutar(baseFetch: typeof fetch, nubeUrl: string): typeof fetch {
  return async (input, init) => {
    const req = new Request(input, init)
    if (!req.url.startsWith(nubeUrl) || !activacion()) return baseFetch(req)
    const ruta = new URL(req.url).pathname
    const esAuth = ruta.includes('/auth/v1/')
    const tok = bearer(req.headers)
    const local = async () => (await obtenerServidor()).atender(req.clone())
    const enCopia = !isOnline() || (!esAuth && (esTokenLocal(tok) || (await pendientes()) > 0))
    if (localStorage.getItem('montemart.depurar_copia') === '1') console.info('[copia] ruta', req.method, ruta, enCopia ? 'copia' : 'nube', isOnline())
    if (enCopia) return local()
    try {
      const res = await baseFetch(req.clone())
      if (esAuth && res.ok) await recordar(req.clone(), res.clone())
      if (esAuth && ruta.endsWith('/logout') && tok) {
        const sub = leerToken(tok)?.sub
        if (sub) void obtenerServidor().then((s) => s.sesiones.olvidarRefresh(sub)).catch(() => undefined)
      }
      return res
    } catch (e) {
      if (init?.signal?.aborted || (e as Error)?.name === 'AbortError') throw e
      if (req.method === 'GET' || req.method === 'HEAD' || esAuth) return local()
      throw e
    }
  }
}

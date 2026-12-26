// Llamadas a la nube (Supabase) que usa la copia local para copiar y sincronizar.

/** No se pudo llegar a la nube (sin internet o la nube no responde): se reintenta después. */
export class SinNube extends Error {
  constructor(motivo: string) {
    super('No hay conexión con la nube: ' + motivo)
    this.name = 'SinNube'
  }
}

export class Nube {
  readonly url: string
  readonly clave: string
  private readonly fetchFn: typeof fetch
  constructor(url: string, clave: string, fetchFn: typeof fetch = (...a) => fetch(...a)) {
    this.url = url
    this.clave = clave
    this.fetchFn = fetchFn
  }

  /** Llama una función de la nube; con `sesion` (token de un usuario) actúa como ese usuario. */
  async rpc<T>(nombre: string, args: object, sesion?: string, ms = 90000): Promise<T> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: this.clave }
    if (sesion) headers.Authorization = `Bearer ${sesion}`
    else if (!this.clave.startsWith('sb_')) headers.Authorization = `Bearer ${this.clave}`
    let res: Response
    try {
      res = await this.fetchFn(`${this.url.replace(/\/+$/, '')}/rest/v1/rpc/${nombre}`, {
        method: 'POST', headers, body: JSON.stringify(args), signal: AbortSignal.timeout(ms),
      })
    } catch (e) {
      throw new SinNube((e as Error).message)
    }
    const texto = await res.text()
    if (res.status >= 500) throw new SinNube(`la nube respondió ${res.status}`)
    if (res.status >= 300) {
      let msg = ''
      try { msg = (JSON.parse(texto) as { message?: string }).message ?? '' } catch { /* sin cuerpo JSON */ }
      throw new Error(msg || `La nube respondió ${res.status}`)
    }
    return JSON.parse(texto) as T
  }
}

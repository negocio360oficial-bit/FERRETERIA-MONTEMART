// Traduce errores de PostgREST / PostgreSQL / Auth a mensajes claros en español.
type AnyError = { message?: string; code?: string; details?: string; hint?: string; status?: number } | null | undefined

export class AppError extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

export function friendlyError(err: unknown): string {
  const e = err as AnyError
  if (!e) return 'Ocurrió un error inesperado'
  const msg = e.message ?? String(err)
  switch (e.code) {
    case '42501':
      return msg.includes('row-level security') || msg.includes('permission denied')
        ? 'No tiene permiso para realizar esta operación'
        : msg
    case '23505':
      return 'Ya existe un registro con esos datos (código o nombre duplicado)'
    case '23503':
      return msg.startsWith('La ') || msg.startsWith('El ') ? msg : 'El registro está relacionado con otros datos'
    case '23514':
      return 'Algún dato no cumple las reglas permitidas. Revise el formulario.'
    case '28000':
    case 'PGRST301':
      return 'Su sesión expiró. Inicie sesión nuevamente.'
  }
  if (msg === 'Invalid login credentials') return 'Usuario o contraseña incorrectos'
  if (msg.includes('Email not confirmed')) return 'Debe confirmar su correo antes de ingresar'
  if (/rate limit|too many/i.test(msg)) return 'Demasiados intentos. Espere unos minutos e intente de nuevo.'
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Sin conexión con el servidor. Verifique su internet.'
  return msg
}

/** Resultado estándar de las RPC que devuelven {ok, message}. */
export type RpcResult = { ok: boolean; code?: string; message?: string; [k: string]: unknown }

export function assertRpcOk(data: unknown): RpcResult {
  const r = data as RpcResult | null
  if (r && r.ok === false) throw new AppError(r.message ?? 'Operación rechazada', r.code)
  return r ?? { ok: true }
}

// Servidor de la tienda visto desde la NUBE: esta computadora recuerda si la empresa
// tiene servidor y en qué dirección de la red del local está, para poder llevar la
// caja a él cuando se cae el internet (o siempre, si así se eligió en esta computadora).
// Es una preferencia de la computadora (como la sesión), no un dato del negocio.
export type TiendaInfo = { activo: boolean; nombre?: string; direcciones: string[]; empresa?: string; actualizado: string }

const KEY = 'montemart-servidor-tienda'
const PREF = 'montemart-abrir-servidor'
const QUEDARSE = 'montemart-quedarse-nube'

/** Igual que en la base (app.lan_url_ok): solo http de redes privadas, con puerto. */
const LAN = /^http:\/\/(10\.\d{1,3}|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}:\d{2,5}$/
export const direccionValida = (u: unknown): u is string => typeof u === 'string' && LAN.test(u)

function store(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

export function leerTienda(): TiendaInfo | null {
  try {
    const t = JSON.parse(store()?.getItem(KEY) ?? 'null') as TiendaInfo | null
    if (!t || typeof t.activo !== 'boolean') return null
    return { ...t, direcciones: Array.isArray(t.direcciones) ? t.direcciones.filter(direccionValida) : [] }
  } catch { return null }
}

/** Guarda lo que devolvió sync_store_status para la empresa actual. */
export function guardarTienda(empresa: string, data: { activo?: boolean; nombre?: string; direcciones?: unknown } | null) {
  if (!data) return
  const t: TiendaInfo = {
    activo: data.activo === true, nombre: typeof data.nombre === 'string' ? data.nombre : undefined, empresa,
    direcciones: Array.isArray(data.direcciones) ? data.direcciones.filter(direccionValida).slice(0, 4) : [],
    actualizado: new Date().toISOString(),
  }
  try { store()?.setItem(KEY, JSON.stringify(t)) } catch { /* sin almacenamiento */ }
}

/** Dirección para abrir el sistema desde el servidor de la tienda (o null si no hay). */
export const urlServidor = (t: TiendaInfo | null) => (t?.activo && t.direcciones[0] ? `${t.direcciones[0]}/` : null)

export const abrirSiempre = () => { try { return store()?.getItem(PREF) === '1' } catch { return false } }
export function setAbrirSiempre(v: boolean) {
  try { if (v) store()?.setItem(PREF, '1'); else store()?.removeItem(PREF) } catch { /* sin almacenamiento */ }
}

/** «Quedarme en la nube»: solo para esta ventana (al cerrarla se vuelve a ofrecer). */
export const quedarseEnNube = () => { try { return sessionStorage.getItem(QUEDARSE) === '1' } catch { return false } }
export function setQuedarseEnNube() { try { sessionStorage.setItem(QUEDARSE, '1') } catch { /* sin almacenamiento */ } }

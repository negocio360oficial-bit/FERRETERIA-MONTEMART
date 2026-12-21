// Servidor de la tienda: cuando el sistema lo entrega una computadora del local
// (programa «Servidor de la tienda»), esa computadora inyecta su configuración y la
// aplicación trabaja contra ella —sin internet— en lugar de la nube.
export type ServidorLocal = { url: string; anonKey: string; empresa?: string; nodo?: string; nodoId?: string }

const raw = (globalThis as { __MONTEMART_SERVIDOR__?: ServidorLocal }).__MONTEMART_SERVIDOR__

export const servidorLocal: ServidorLocal | null =
  raw && typeof raw.url === 'string' && typeof raw.anonKey === 'string' ? raw : null

/**
 * Esta ventana es una caja que trabaja con la computadora principal por la red del
 * local (no es la principal misma): si la principal se apaga, la caja sigue vendiendo
 * con su copia y le envía las ventas cuando vuelve.
 */
export const enCaja: boolean = !!servidorLocal && typeof location !== 'undefined'
  && !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)

/** Lo que tiene que volver para enviar las ventas guardadas en esta computadora. */
export const queVuelva = enCaja ? 'la computadora principal' : servidorLocal ? 'el servidor de la tienda' : 'el internet'

// Servidor de la tienda: cuando el sistema lo entrega una computadora del local
// (programa «Servidor de la tienda»), esa computadora inyecta su configuración y la
// aplicación trabaja contra ella —sin internet— en lugar de la nube.
export type ServidorLocal = { url: string; anonKey: string; empresa?: string; nodo?: string }

const raw = (globalThis as { __MONTEMART_SERVIDOR__?: ServidorLocal }).__MONTEMART_SERVIDOR__

export const servidorLocal: ServidorLocal | null =
  raw && typeof raw.url === 'string' && typeof raw.anonKey === 'string' ? raw : null

/**
 * UUID v4 para identificar cada operación (idempotencia: el servidor no repite una venta o pago
 * si llega dos veces). crypto.randomUUID solo existe en páginas seguras (HTTPS) y navegadores
 * recientes; en tabletas viejas o en la red local se arma con crypto.getRandomValues.
 */
export function newUuid(): string {
  const c = globalThis.crypto
  if (typeof c?.randomUUID === 'function') return c.randomUUID()
  const b = new Uint8Array(16)
  c.getRandomValues(b)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

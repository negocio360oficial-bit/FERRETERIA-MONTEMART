// Firma un JWT HS256 con la clave local de E2E (nunca la de producción).
import { createHmac } from 'node:crypto'
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url')
export function sign(payload, secret = process.env.E2E_JWT_SECRET) {
  if (!secret) throw new Error('Falta E2E_JWT_SECRET')
  const head = b64({ alg: 'HS256', typ: 'JWT' })
  const body = b64({ iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, ...payload })
  return `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`
}
if (import.meta.url === `file://${process.argv[1]}`) console.log(sign({ role: process.argv[2] ?? 'anon' }))

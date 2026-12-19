// "Internet" de la prueba del servidor de la tienda. Simula lo que usa la tienda de Supabase:
//  - /rest/v1/*            → PostgREST de la nube simulada
//  - /storage/v1/...       → depósito product-images (archivos en $E2E_OUT/nube_storage y filas en storage.objects);
//                            leer es público, escribir/borrar solo con la clave service_role (como en Supabase)
//  - /functions/v1/sync-imagen → la Edge Function real (supabase/functions/sync-imagen), corriendo en Deno
//  - /auth/v1/token?grant_type=password → inicio de sesión (contraseña verificada con crypt, JWT firmado
//                            con el secreto LOCAL de la prueba): lo usa la primera configuración de la principal
// Apagar este proceso = se cae el internet.
const http = require('http')
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const { createHmac } = require('crypto')

const DIR = path.join(process.env.E2E_OUT, 'nube_storage')
const SERVICE = process.env.E2E_SERVICE_KEY
const RUTA = /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{1,80}\.(webp|jpg|jpeg|png)$/
// Variables de psql (:'a0') solo se reemplazan leyendo de la entrada estándar, no con -c.
const sql = (q, ...args) => execFileSync('psql', ['-At', '-d', 'erp_nube', '-v', 'ON_ERROR_STOP=1', ...args.flatMap((a, i) => ['-v', `a${i}=${a}`])], { encoding: 'utf8', input: q })
const pasar = (req, res, port, ruta) => {
  const up = http.request({ host: '127.0.0.1', port, path: ruta, method: req.method, headers: req.headers },
    (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res) })
  up.on('error', () => { res.writeHead(502); res.end() })
  req.pipe(up)
}
const responder = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const firmar = (payload) => {
  const head = b64({ alg: 'HS256', typ: 'JWT' })
  const body = b64({ iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, ...payload })
  return `${head}.${body}.${createHmac('sha256', process.env.E2E_JWT_SECRET).update(`${head}.${body}`).digest('base64url')}`
}

http.createServer((req, res) => {
  const u = req.url.split('?')[0]
  if (u === '/auth/v1/token' && req.method === 'POST' && req.url.includes('grant_type=password')) {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      let b = {}
      try { b = JSON.parse(Buffer.concat(chunks).toString()) } catch { /* vacío */ }
      const id = sql("select id from auth.users where email = :'a0' and encrypted_password = crypt(:'a1', encrypted_password)",
        String(b.email ?? ''), String(b.password ?? '')).trim()
      if (!id) return responder(res, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' })
      responder(res, 200, { access_token: firmar({ sub: id, role: 'authenticated' }), token_type: 'bearer', expires_in: 3600 })
    })
    return
  }
  if (u.startsWith('/rest/v1')) return pasar(req, res, 3556, req.url.replace(/^\/rest\/v1/, '') || '/')
  if (u === '/functions/v1/sync-imagen') return pasar(req, res, 3558, '/')
  const pub = u.match(/^\/storage\/v1\/object\/public\/product-images\/(.+)$/)
  if (pub && req.method === 'GET') {
    const f = path.join(DIR, pub[1])
    if (!RUTA.test(pub[1]) || !fs.existsSync(f)) return responder(res, 404, { message: 'Object not found' })
    res.writeHead(200, { 'Content-Type': 'image/webp' }); return res.end(fs.readFileSync(f))
  }
  if (u.startsWith('/storage/v1/object/product-images')) {
    if (req.headers.authorization !== `Bearer ${SERVICE}`) return responder(res, 403, { message: 'new row violates row-level security policy' })
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const body = Buffer.concat(chunks)
      const name = u.replace(/^\/storage\/v1\/object\/product-images\/?/, '')
      if (req.method === 'POST' && RUTA.test(name)) {
        fs.mkdirSync(path.dirname(path.join(DIR, name)), { recursive: true })
        fs.writeFileSync(path.join(DIR, name), body)
        sql("insert into storage.objects(bucket_id, name) select 'product-images', :'a0' where not exists (select 1 from storage.objects where name = :'a0')", name)
        return responder(res, 200, { Key: `product-images/${name}` })
      }
      if (req.method === 'DELETE' && name === '') {
        const { prefixes = [] } = JSON.parse(body.toString() || '{}')
        for (const p of prefixes) {
          if (!RUTA.test(p)) continue
          fs.rmSync(path.join(DIR, p), { force: true })
          sql("delete from storage.objects where bucket_id = 'product-images' and name = :'a0'", p)
        }
        return responder(res, 200, prefixes.map((name) => ({ name })))
      }
      return responder(res, 400, { message: 'No soportado en la simulación' })
    })
    return
  }
  responder(res, 404, { message: 'No existe en la nube simulada' })
}).listen(3557, '127.0.0.1')

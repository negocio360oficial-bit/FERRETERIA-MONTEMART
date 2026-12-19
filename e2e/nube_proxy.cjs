// "Internet" de la prueba del servidor de la tienda: como en Supabase, la API de
// la nube simulada vive bajo /rest/v1. Apagar este proceso = se cae el internet.
const http = require('http')
http.createServer((req, res) => {
  const up = http.request({ host: '127.0.0.1', port: 3556, path: req.url.replace(/^\/rest\/v1/, '') || '/', method: req.method, headers: req.headers },
    (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res) })
  up.on('error', () => { res.writeHead(502); res.end() })
  req.pipe(up)
}).listen(3557, '127.0.0.1')

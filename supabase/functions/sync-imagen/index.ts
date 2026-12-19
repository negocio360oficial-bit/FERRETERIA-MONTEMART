// Edge Function: el servidor de la tienda sube a la nube las fotos de productos
// que se cargaron en la tienda (ver docs/ARQUITECTURA.md §11.3).
// - No hay sesión de usuario: el servidor se identifica con su token de
//   vinculación (cabecera x-montemart-nodo). Se despliega sin verify_jwt.
// - public.sync_image_check (solo service_role) decide: servidor activo, ruta de
//   su empresa y que un producto de esa empresa use la foto. La clave
//   service_role solo existe aquí (variable SUPABASE_SERVICE_ROLE_KEY).
// - Se comprueba que el contenido sea realmente una imagen y que no pase de 512 KB.
// - Después de guardarla borra las fotos viejas de ese producto que ya nadie usa.
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const MAX_BYTES = 512 * 1024 // igual que el depósito product-images
const RUTA = /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{1,80}\.(webp|jpg|jpeg|png)$/

function tipoImagen(b: Uint8Array): string | null {
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  return null
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, message: 'Método no permitido' }, 405)
  const token = req.headers.get('x-montemart-nodo') ?? ''
  const ruta = req.headers.get('x-montemart-ruta') ?? ''
  if (token.length < 40 || !RUTA.test(ruta)) return json({ ok: false, motivo: 'ruta', message: 'Solicitud inválida' }, 400)

  const url = Deno.env.get('SUPABASE_URL')!
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const headers = { apikey: key, Authorization: `Bearer ${key}` }

  // 1) ¿Puede este servidor subir esta foto? (antes de leer el archivo)
  const chk = await fetch(`${url}/rest/v1/rpc/sync_image_check`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: token, p_path: ruta }),
  })
  const res = await chk.json().catch(() => null)
  if (!chk.ok) {
    const denegado = res?.code === '42501'
    return json({ ok: false, message: denegado ? 'Servidor no vinculado o revocado' : 'No se pudo verificar la foto' }, denegado ? 401 : 502)
  }
  if (!res?.ok) return json({ ok: false, motivo: res?.motivo, message: res?.message ?? 'Foto rechazada' })

  // 2) Contenido: imagen de verdad y dentro del límite.
  const largo = Number(req.headers.get('content-length') ?? '0')
  if (largo > MAX_BYTES) return json({ ok: false, motivo: 'tamano', message: 'La foto pasa de 512 KB' }, 413)
  const bytes = new Uint8Array(await req.arrayBuffer())
  if (bytes.length > MAX_BYTES) return json({ ok: false, motivo: 'tamano', message: 'La foto pasa de 512 KB' }, 413)
  const tipo = tipoImagen(bytes)
  if (!tipo) return json({ ok: false, motivo: 'tipo', message: 'El archivo no es una imagen' }, 415)

  // 3) Guardar (si ya estaba, se reemplaza: la ruta es única por foto).
  const up = await fetch(`${url}/storage/v1/object/product-images/${ruta}`, {
    method: 'POST', headers: { ...headers, 'Content-Type': tipo, 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }, body: bytes,
  })
  if (!up.ok) return json({ ok: false, message: `No se pudo guardar la foto (${up.status})` }, 502)

  // 4) Fotos viejas del mismo producto que ya nadie usa.
  const viejas: string[] = Array.isArray(res.obsoletas) ? res.obsoletas : []
  if (viejas.length) {
    await fetch(`${url}/storage/v1/object/product-images`, {
      method: 'DELETE', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: viejas }),
    }).catch(() => null)
  }
  return json({ ok: true, borradas: viejas.length })
})

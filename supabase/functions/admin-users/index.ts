// Edge Function: alta de usuarios de la empresa.
// - Verifica el JWT del administrador que llama.
// - Crea (o reutiliza) la cuenta en Supabase Auth con la clave service_role,
//   que SOLO existe en el servidor (variable SUPABASE_SERVICE_ROLE_KEY).
// - Asigna rol y sucursales llamando a public.add_member CON EL TOKEN DEL
//   ADMINISTRADOR: la autorización la decide PostgreSQL, no esta función.
import { createClient } from 'npm:@supabase/supabase-js@2'

const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? '*'
const cors = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

type Body = {
  company_id: string
  email: string
  full_name: string
  password?: string
  role_id: string
  all_branches: boolean
  branch_ids: string[]
  redirect_to?: string
}

const UUID = /^[0-9a-f-]{36}$/i

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ ok: false, message: 'Método no permitido' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const authHeader = req.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ')) return json({ ok: false, message: 'Sesión no válida' }, 401)

  // Cliente con la identidad del administrador (respeta RLS).
  const asCaller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } })
  const { data: caller, error: callerErr } = await asCaller.auth.getUser()
  if (callerErr || !caller.user) return json({ ok: false, message: 'Sesión no válida' }, 401)

  let body: Body
  try { body = await req.json() } catch { return json({ ok: false, message: 'Solicitud inválida' }, 400) }

  const email = String(body.email ?? '').trim().toLowerCase()
  const fullName = String(body.full_name ?? '').trim()
  if (!UUID.test(body.company_id ?? '') || !UUID.test(body.role_id ?? '')) return json({ ok: false, message: 'Datos inválidos' }, 400)
  if (!/^\S+@\S+\.\S+$/.test(email)) return json({ ok: false, message: 'Correo no válido' }, 400)
  if (fullName.length < 2) return json({ ok: false, message: 'El nombre es obligatorio' }, 400)
  if (body.password && (body.password.length < 10 || !/[A-Za-z]/.test(body.password) || !/\d/.test(body.password))) {
    return json({ ok: false, message: 'La contraseña debe tener mínimo 10 caracteres, con letras y números' }, 400)
  }
  const branchIds = Array.isArray(body.branch_ids) ? body.branch_ids.filter((b) => UUID.test(b)) : []

  // Verificación previa de permiso (la definitiva la hace add_member).
  const { data: perms, error: permErr } = await asCaller.rpc('my_permissions', { p_company: body.company_id })
  if (permErr) return json({ ok: false, message: permErr.message }, 400)
  if (!(perms as string[]).includes('usuarios.administrar')) {
    return json({ ok: false, message: 'No tiene permiso para administrar usuarios' }, 403)
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  // ¿Ya existe la cuenta? (p. ej., usuario de otra empresa o reinvitado)
  let userId: string | null = null
  const { data: existing } = await admin.schema('public').from('profiles').select('id').eq('email', email).maybeSingle()
  if (existing?.id) {
    userId = existing.id
  } else if (body.password) {
    const { data, error } = await admin.auth.admin.createUser({
      email, password: body.password, email_confirm: true, user_metadata: { full_name: fullName },
    })
    if (error) return json({ ok: false, message: error.message }, 400)
    userId = data.user.id
  } else {
    // URL de la app (Supabase solo la acepta si está en Authentication > URL Configuration).
    const redirectTo = /^https?:\/\//.test(body.redirect_to ?? '') ? body.redirect_to : undefined
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName }, redirectTo })
    if (error) return json({ ok: false, message: error.message }, 400)
    userId = data.user.id
  }

  const { data: result, error: addErr } = await asCaller.rpc('add_member', {
    p_company: body.company_id, p_user: userId, p_role_id: body.role_id,
    p_all_branches: !!body.all_branches, p_branch_ids: branchIds,
  })
  if (addErr) return json({ ok: false, message: addErr.message }, 400)
  return json(result)
})
